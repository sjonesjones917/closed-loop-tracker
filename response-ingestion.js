(()=>{
'use strict';

const schema=globalThis.closedLoopWorkflowSchema;
const workflow=globalThis.closedLoopWorkflowEngine;
const hash=globalThis.closedLoopHash;
const testRuntime=globalThis.closedLoopTestRuntime;
if(!schema||!workflow||!hash||!testRuntime)throw new Error('workflow-schema.js, test-runtime.js, workflow-engine.js, and hash.js must load before response-ingestion.js.');

const TOP_LEVEL_KEYS=Object.freeze(['schema','contractProfileId','jobId','stage','operation','promptIdentity','packageId','operationReservationId','challengeNonce','scope','responseType','humanInputRequests','humanAuthorityCandidates','stageData','records','evidence','unresolved','warnings','attachments']);
const RECORD_KEYS=Object.freeze(['tempKey','targetId','fields','relationships','evidenceRefs','notes']);
const EVIDENCE_KEYS=Object.freeze(['temporaryKey','kind','description','authorityType','sourceRef','location','content','attachmentRef','notes']);
const QUESTION_KEYS=Object.freeze(['temporaryKey','question','whyRequired','affectedStageFields','affectedRecords','answerType','allowedValues','blocking']);
const HUMAN_AUTHORITY_CANDIDATE_KEYS=Object.freeze(['temporaryKey','label','value','authorityClass','claimedConversationBasis','externalResponsePointer','affectedStageFields','affectedRecords','decisionPurpose','targetFamily','targetId']);
const HUMAN_AUTHORITY_CLASSES=Object.freeze(['HUMAN','HUMAN_DECISION']);
const ATTACHMENT_KEYS=Object.freeze(['temporaryKey','attachmentSlotId','role','filename','mediaType','byteSize','sha256','required']);
const UNRESOLVED_KEYS=Object.freeze(['temporaryKey','kind','description','whyBlocking','affectedStageFields','affectedRecords','blocking']);
const WARNING_KEYS=Object.freeze(['code','message','path']);
const UNRESOLVED_KINDS=schema.RESPONSE_UNRESOLVED_KINDS;
const ANSWER_TYPES=schema.HUMAN_INPUT_ANSWER_TYPES;
const RESPONSE_SCOPE_KEYS=Object.freeze(['projectRevision',...new Set(Object.values(schema.STAGE_OPERATION_SCOPE_MATRIX).flatMap(contract=>contract.requiredDimensions))]);

const clone=workflow.clone;
const acceptancePromptOwner=globalThis.closedLoopPromptEngine;
const acceptanceNativeClone=typeof globalThis.structuredClone==='function'&&
  /^function structuredClone\(\)\s*\{\s*\[native code\]\s*\}$/.test(Function.prototype.toString.call(globalThis.structuredClone))?globalThis.structuredClone:null;
const applyNativeClone=Reflect.apply;
function cloneProject(project,owned=null){
 const copier=globalThis.structuredClone,copied=typeof copier==='function'?applyNativeClone(copier,globalThis,[project]):clone(project);
 const promptOwner=globalThis.closedLoopPromptEngine;
 promptOwner?.copyRetainedPromptContextFiles?.(project,copied);
 if(owned)owned.native=Boolean(acceptanceNativeClone)&&copier===acceptanceNativeClone&&promptOwner===acceptancePromptOwner&&globalThis.closedLoopPromptEngine===promptOwner;
 return copied;
}
const now=workflow.now;
const safe=workflow.safe;
const upper=workflow.upper;
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
const pointerEscape=value=>String(value).replaceAll('~','~0').replaceAll('/','~1');

// References name only facts actually supplied by this operation. Freshness and
// byte custody are checked separately by the canonical reference authority.
function operationProvidesReference(promptRecord,family,recordId){
  const id=String(recordId||'');
  if(safe(promptRecord?.contextManifest?.readCollections?.[family]).some(row=>String(row.id)===id))return true;
  if(family==='artifacts'){
    if(safe(promptRecord?.contextManifest?.executionHandoff?.send).some(row=>String(row.artifactId)===id))return true;
    if(safe(promptRecord?.contextManifest?.intakeCoverageManifest?.units).some(row=>row.kind==='SUPPLIED_MATERIAL'&&String(row.artifactId)===id))return true;
  }
  return Object.entries(schema.SCOPE_REFERENCE_FAMILIES).some(([key,collection])=>collection===family&&String(promptRecord?.scope?.[key]||'')===id);
}
function validateNestedResponseFields(value,family,path,issues){
  for(const [key,definition] of Object.entries(schema.RESPONSE_NESTED_FIELD_CONTRACTS[family]))validateValue(definition,value[key],`${path}/${key}`,issues,{required:definition.valueType==='STRING'&&definition.required});
}
function validResponseIdentity(reference,rule=schema.RESPONSE_RELATIONSHIP_REFERENCE_CONTRACT){
  if(!object(reference))return false;
  const keys=rule.allowedKeys.filter(key=>Object.hasOwn(reference,key));
  if(keys.length!==rule.identityMemberCount)return false;
  const key=keys[0],value=reference[key];
  if(typeof value!=='string'||!value.trim())return false;
  return key!=='tempKey'||new RegExp(rule.temporaryKey.pattern).test(value);
}
function diagnosticPreview(value,maximum){
  const text=safeDiagnosticText(value),suffix=schema.RESPONSE_DIAGNOSTIC_CONTRACT.previewSuffix;if(text.length<=maximum)return text;
  let preview=text.slice(0,maximum-suffix.length);const final=preview.charCodeAt(preview.length-1);if(final>=0xD800&&final<=0xDBFF)preview=preview.slice(0,-1);return preview+suffix;
}
const issue=(code,path,message,severity='ERROR')=>{const contract=schema.RESPONSE_DIAGNOSTIC_CONTRACT;return {code:diagnosticPreview(code,contract.maxCodeCodeUnits),path:diagnosticPreview(path,contract.maxPathCodeUnits),message:diagnosticPreview(message,contract.maxMessageCodeUnits),severity};};
const unknownKeys=(value,allowed,path,issues)=>{
  if(!object(value))return;
  for(const key of Object.keys(value))if(!allowed.includes(key))issues.push(issue('UNKNOWN_PROPERTY',`${path}/${pointerEscape(key)}`,`Unknown property ${key}.`));
};

const byteLength=text=>new TextEncoder().encode(String(text??'')).byteLength;
// Curly quotation marks are legal Unicode data inside an ASCII-delimited JSON
// string. They are unsafe only when used as JSON syntax outside such a string.
function hasUnsafeSmartJsonDelimiter(raw){
  const text=String(raw??'');if(!/[“”]/.test(text))return false;
  let inString=false,escaped=false;
  for(const c of text){
    if(inString){
      if(escaped){escaped=false;continue;}
      if(c==='\\'){escaped=true;continue;}
      if(c==='"'){inString=false;}
      continue;
    }
    if(c==='"'){inString=true;continue;}
    if(c==='“'||c==='”')return true;
  }
  return false;
}
// Decode member names for duplicate-key identity; value strings only need to
// be scanned here. JSON.parse subsequently validates and materializes values.
// Building a character-by-character copy of discarded values amplified large
// complete accounting responses into millions of temporary string nodes.
function scanJsonAmbiguity(raw,maxDepth,{responseContract=false}={}){
 let i=0,depth=0;
 const ws=()=>{while(/\s/.test(raw[i]||''))i++;};
 const preflight=(code,path,message)=>{const detail=issue(code,'/'+path.map(pointerEscape).join('/'),message+' Response shape preflight stopped at this error; diagnostics are incomplete. Correct this error pattern throughout the response and revalidate. Exact original bytes remain preserved.');throw Object.assign(new Error(detail.message),{code:detail.code,path:detail.path,responseShapePreflight:true});};
 // Native search skips ordinary value text; escape handling and decoded keys
 // retain the exact scanner grammar, with JSON.parse validating string syntax.
 const quoteOrEscape=/["\\]/g;
 const str=(decode=false)=>{const start=i;if(raw[i++]!=='"')throw new Error('Expected string.');while(i<raw.length){quoteOrEscape.lastIndex=i;const match=quoteOrEscape.exec(raw);if(!match)break;i=quoteOrEscape.lastIndex;if(match[0]==='"')return decode?JSON.parse(raw.slice(start,i)):undefined;i++;}throw new Error('Unterminated string.');};
 const ruleAt=path=>responseContract?schema.responseJsonScanRule(path):null;
 const kindAt=()=>raw[i]==='{'?'OBJECT':raw[i]==='['?'ARRAY':raw[i]==='"'?'STRING':raw.startsWith('null',i)?'NULL':raw.startsWith('true',i)||raw.startsWith('false',i)?'BOOLEAN':raw[i]==='-'||/[0-9]/.test(raw[i]||'')?'NUMBER':'INVALID';
 const checkKind=(rule,path,kind)=>{
  if(!rule||kind==='INVALID')return;if(path.length===0&&kind!=='OBJECT')preflight('INVALID_ROOT',path,'The response root must be one JSON object.');if(kind==='NULL'){if(rule.nullable===false)preflight('PROHIBITED_NULL',path,'Null is not permitted by the published response field contract.');return;}
  const type=rule.valueType,allowed=type==='JSON'?null:type==='NUMBER'?['NUMBER','STRING']:type==='ENUM'?(rule.enumValues?.length?[...new Set(rule.enumValues.map(value=>typeof value==='string'?'STRING':typeof value==='boolean'?'BOOLEAN':'NUMBER'))]:null):['STRING','REFERENCE'].includes(type)?['STRING']:type==='INTEGER'?['NUMBER']:type?.endsWith('_ARRAY')?['ARRAY']:type?[type]:null;
  if(allowed&&!allowed.includes(kind))preflight('WRONG_VALUE_TYPE',path,'Expected '+type+' according to the published response field contract.');
 };
 const value=(path=[])=>{ws();const rule=ruleAt(path);checkKind(rule,path,kindAt());const c=raw[i];if(c==='{')return obj(path,rule);if(c==='[')return arr(path,rule);if(c==='"'){str();return;}const m=raw.slice(i).match(/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/);if(!m)throw new Error('Invalid JSON token.');i+=m[0].length;};
 const finishObject=(path,rule,keys)=>{if(!rule)return;for(const [key,definition]of Object.entries(rule.fields||{}))if(definition.required&&!keys.has(key))preflight('MISSING_REQUIRED_FIELD',[...path,key],key+' is required by the published response field contract.');if(rule.identity&&rule.identity.allowedKeys.filter(key=>keys.has(key)).length!==rule.identity.identityMemberCount)preflight(rule.identityErrorCode||'INVALID_RECORD_IDENTITY',path,'Provide exactly one of the published identity members: '+rule.identity.allowedKeys.join(', ')+'.');};
 const obj=(path,rule)=>{depth++;if(depth>maxDepth){const e=new Error('JSON nesting exceeds the stage resource limit.');e.code='EXCESSIVE_JSON_DEPTH';throw e;}i++;const keys=new Set();ws();if(raw[i]==='}'){i++;depth--;finishObject(path,rule,keys);return;}while(i<raw.length){ws();const key=str(true);if(keys.has(key)){const e=new Error(`Duplicate member ${safeDiagnosticText(key)}.`);e.code='DUPLICATE_JSON_MEMBER';throw e;}keys.add(key);if(rule?.closed&&!Object.hasOwn(rule.fields||{},key))preflight('UNKNOWN_PROPERTY',[...path,key],'The published closed response object does not permit this property.');ws();if(raw[i++]!==':')throw new Error('Expected colon.');value(responseContract?[...path,key]:path);ws();if(raw[i]==='}'){i++;depth--;finishObject(path,rule,keys);return;}if(raw[i++]!==',')throw new Error('Expected comma.');}throw new Error('Unterminated object.');};
 const arr=(path,rule)=>{depth++;if(depth>maxDepth){const e=new Error('JSON nesting exceeds the stage resource limit.');e.code='EXCESSIVE_JSON_DEPTH';throw e;}i++;ws();if(raw[i]===']'){i++;depth--;return;}let index=0;while(i<raw.length){value(responseContract?[...path,index++]:path);ws();if(raw[i]===']'){i++;depth--;return;}if(raw[i++]!==',')throw new Error('Expected comma.');}throw new Error('Unterminated array.');};
 value();ws();if(i!==raw.length)throw new Error('Trailing material.');
}
function requiredStringEmpty(value,collection,name){return typeof value==='string'&&(collection==='expectedVarianceContracts'&&name==='ALLOWED_VARIANCE'?!/[^\u0009-\u000d\u0020]/u.test(value):!value.trim());}
function validateValue(definition,value,path,issues,{recordCollection=null,recordField=null,required=false,maxTextFieldLength=schema.DEFAULT_RESOURCE_LIMITS.maxTextFieldLength,rejectPlaceholder=true}={}){if(value===null){if(!definition.nullable)issues.push(issue('PROHIBITED_NULL',path,'Null is not permitted.'));return;}const t=definition.valueType;if(t==='JSON'){try{for(const chunk of hash.canonicalChunks(value))void chunk;}catch{issues.push(issue('WRONG_VALUE_TYPE',path,'Expected a canonical JSON value.'));}}const emptyString=requiredStringEmpty(value,recordCollection,recordField);if(required&&emptyString)issues.push(issue('EMPTY_REQUIRED_STRING',path,'Required string is empty.'));if(rejectPlaceholder&&typeof value==='string'&&value.trim()==='<value>')issues.push(issue('PLACEHOLDER_VALUE',path,'Prompt placeholder <value> cannot be accepted as data.'));if(t==='STRING'&&typeof value!=='string')issues.push(issue('WRONG_VALUE_TYPE',path,'Expected STRING.'));else if(t==='INTEGER'&&(!Number.isSafeInteger(value)||Object.is(value,-0)))issues.push(issue('WRONG_VALUE_TYPE',path,'Expected finite INTEGER.'));else if(t==='NUMBER'&&!schema.isCanonicalNumber(value))issues.push(issue('WRONG_VALUE_TYPE',path,'Expected a safe integer or a reduced rational:numerator/denominator exact-number string.'));else if(t==='BOOLEAN'&&typeof value!=='boolean')issues.push(issue('WRONG_VALUE_TYPE',path,'Expected BOOLEAN.'));else if(t==='REFERENCE'&&(typeof value!=='string'||!value.trim()))issues.push(issue('WRONG_VALUE_TYPE',path,'Expected non-empty REFERENCE string.'));else if((t==='STRING_ARRAY'||t==='REFERENCE_ARRAY')&&!Array.isArray(value))issues.push(issue('WRONG_VALUE_TYPE',path,`Expected ${t}.`));else if(t==='STRING_ARRAY'&&Array.isArray(value)&&value.some(v=>typeof v!=='string'))issues.push(issue('WRONG_VALUE_TYPE',path,'STRING_ARRAY items must be strings.'));else if(t==='REFERENCE_ARRAY'&&Array.isArray(value)&&value.some(v=>typeof v!=='string'||!v.trim()))issues.push(issue('WRONG_VALUE_TYPE',path,'REFERENCE_ARRAY items must be non-empty reference strings.'));else if(t==='OBJECT'&&!object(value))issues.push(issue('WRONG_VALUE_TYPE',path,'Expected OBJECT.'));else if(t==='OBJECT_ARRAY'&&(!Array.isArray(value)||value.some(v=>!object(v))))issues.push(issue('WRONG_VALUE_TYPE',path,'Expected OBJECT_ARRAY.'));if(required&&Array.isArray(value)&&!value.length)issues.push(issue('EMPTY_REQUIRED_ARRAY',path,'Required array is empty.'));if(definition.enumValues?.length&&!definition.enumValues.includes(value))issues.push(issue('INVALID_ENUM_VALUE',path,`Value must be one of ${definition.enumValues.join(', ')}.`));if(typeof value==='string'&&Number.isFinite(Number(maxTextFieldLength))&&value.length>Number(maxTextFieldLength))issues.push(issue('TEXT_FIELD_TOO_LARGE',path,'Text field exceeds the configured maximum length.'));if(t==='OBJECT'&&object(value)&&definition.closedProperties)for(const key of Object.keys(value))if(!definition.closedProperties.includes(key))issues.push(issue('UNKNOWN_NESTED_PROPERTY',`${path}/${pointerEscape(key)}`,`Unknown nested property ${key}.`));}
function currentScope(project,promptRecord){return clone(promptRecord?.scope||{});}
function currentPromptEngineVersion(stage,operation){const prompts=globalThis.closedLoopPromptEngine;return prompts?.versionFor?.(stage,operation)||prompts?.version||null;}

function safeDiagnosticText(value){return String(value).replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g,unit=>unit.length===2?unit:'\\u'+unit.charCodeAt(0).toString(16).padStart(4,'0'));}
function canonicalEnvelopeState(envelope,{digest=true}={}){
  if(!object(envelope))return {valid:false,issue:issue('INVALID_ROOT','/','The response root must be one JSON object.')};
  try{if(digest)return {valid:true,sha256:hash.canonicalEnvelopeSha256(envelope)};for(const chunk of hash.canonicalChunks(envelope))void chunk;return {valid:true};}
  catch(error){const reason=safeDiagnosticText(error.message||'The response contains an unsupported canonical JSON value.');return {valid:false,issue:issue('NONCANONICAL_JSON_VALUE','/',reason+' Return Unicode scalar text and safe-integer JSON numbers or the published exact-number string encoding; preserve the application-provided response identities.')};}
}
function strictParse(text,{limits=schema.DEFAULT_RESOURCE_LIMITS,responseContract=false}={}){
  const raw=String(text??'');/* Closed parser contract for response.json: the published instruction requires UTF-8 without a byte-order mark. The mark stays in the preserved text (byte identity) and the attempt is rejected here, by the validator, so it keeps the audit trail of every other rejected response. */if(responseContract&&raw.charCodeAt(0)===0xFEFF)throw Object.assign(new Error('The response file starts with a UTF-8 byte-order mark (bytes EF BB BF), so it was not parsed and nothing in it was checked. response.json must be UTF-8 without a byte-order mark. Save response.json without that mark.'),{code:'RESPONSE_FILE_BOM'});const trimmed=raw.trim();if(hasUnsafeSmartJsonDelimiter(trimmed))throw Object.assign(new Error('Smart or curly quotation marks cannot be used as JSON syntax. Use ASCII U+0022 quotation marks for keys and string delimiters.'),{code:'UNSAFE_SMART_QUOTES'});if(!trimmed)throw Object.assign(new Error('Returned output is empty.'),{code:'EMPTY_RESPONSE'});if(byteLength(raw)>limits.maxRawResponseBytes)throw Object.assign(new Error('Returned output exceeds the stage byte limit.'),{code:'OVERSIZED_RESPONSE'});if(trimmed.startsWith('```')||trimmed.endsWith('```'))throw Object.assign(new Error('The response must be one JSON object without a Markdown code fence.'),{code:'NON_JSON_WRAPPER'});
  const parseCandidate=(candidate)=>{try{scanJsonAmbiguity(candidate,limits.maxJsonDepth,{responseContract});}catch(error){if(error.code)throw error;}return JSON.parse(candidate);};
  let envelope;try{envelope=parseCandidate(trimmed);}catch(error){if(error.code)throw error;const likelyTruncated=!trimmed.endsWith('}')||((trimmed.match(/{/g)||[]).length!==(trimmed.match(/}/g)||[]).length);throw Object.assign(new Error(`Response JSON could not be parsed: ${safeDiagnosticText(error.message)}`),{code:likelyTruncated?'TRUNCATED_RESPONSE':'MALFORMED_JSON',cause:error});}
  if(!object(envelope))throw Object.assign(new Error('The response root must be one JSON object.'),{code:'INVALID_ROOT'});const canonical=canonicalEnvelopeState(envelope,{digest:false});if(!canonical.valid)throw Object.assign(new Error(canonical.issue.message),{code:canonical.issue.code});return envelope;
}

function remapBlindAliases(envelope,promptRecord){
  const entries=safe(promptRecord?.contextManifest?.blindAliasMap);if(!entries.length)return {envelope,changed:false};
  const byAlias=new Map(),seenAliases=new Map();
  for(const entry of entries){
    if(typeof entry.alias==='string'&&entry.alias){
      const prior=seenAliases.get(entry.alias);
      if(prior&&(prior.kind!==entry.kind||prior.canonicalId!==entry.canonicalId))throw Object.assign(new Error('The application-owned blind mapping is ambiguous. Preserve this response and generate a fresh instruction/package with a valid current context; do not supply replacement mappings.'),{code:'DUPLICATE_BLIND_ALIAS',path:'/prompt/contextManifest/blindAliasMap'});
      seenAliases.set(entry.alias,{kind:entry.kind,canonicalId:entry.canonicalId});
    }
    const family=Object.keys(schema.RECORD_SCHEMAS).find(name=>schema.RECORD_SCHEMAS[name].idField===entry.kind);
    if(family&&typeof entry.alias==='string'&&entry.alias&&typeof entry.canonicalId==='string'&&entry.canonicalId)byAlias.set(entry.alias,{family,id:entry.canonicalId});
  }
  const mapped=clone(envelope);let changed=false;
  const identity=(value,family)=>{const entry=byAlias.get(value);if(entry&&entry.family===family){changed=true;return entry.id;}return value;};
  const reference=(value,family)=>{if(object(value)&&Object.hasOwn(value,'recordId'))value.recordId=identity(value.recordId,family);};
  const typedValue=(value,definition,family)=>definition?.valueType==='REFERENCE'?identity(value,family):definition?.valueType==='REFERENCE_ARRAY'&&Array.isArray(value)?value.map(item=>identity(item,family)):value;
  // A prompt alias is an application reference, never a text normalizer.
  // Do not walk prose, evidence content, literal JSON, filenames or temp keys.
  if(object(mapped.scope))for(const [key,family] of Object.entries(schema.SCOPE_REFERENCE_FAMILIES))if(Object.hasOwn(mapped.scope,key))mapped.scope[key]=identity(mapped.scope[key],family);
  if(object(mapped.stageData))for(const [name,value] of Object.entries(mapped.stageData)){
    const stage=Number.isSafeInteger(mapped.stage)?mapped.stage:null,definition=schema.STAGE_FIELDS[stage]?.[name],family=schema.FIELD_REGISTRY[`STAGE.${stage}.${name}`]?.relationshipTarget;
    if(family)mapped.stageData[name]=typedValue(value,definition,family);
  }
  if(object(mapped.records))for(const [family,rows] of Object.entries(mapped.records)){
    const definition=Object.hasOwn(schema.RECORD_SCHEMAS,family)?schema.RECORD_SCHEMAS[family]:null;if(!definition||!Array.isArray(rows))continue;
    for(const row of rows){
      if(!object(row))continue;
      if(Object.hasOwn(row,'targetId'))row.targetId=identity(row.targetId,family);
      if(object(row.fields))for(const [name,value] of Object.entries(row.fields))row.fields[name]=typedValue(value,schema.recordResponseFieldDefinition(family,name),definition.relationships[name]);
      if(object(row.relationships))for(const [name,value] of Object.entries(row.relationships))reference(value,definition.relationships[name]);
    }
  }
  for(const row of safe(mapped.evidence)){if(!object(row))continue;reference(row.sourceRef,'sources');reference(row.attachmentRef,'artifacts');}
  for(const candidate of safe(mapped.humanAuthorityCandidates))if(object(candidate)&&typeof candidate.targetFamily==='string'&&Object.hasOwn(schema.RECORD_SCHEMAS,candidate.targetFamily))candidate.targetId=identity(candidate.targetId,candidate.targetFamily);
  if(changed)Object.defineProperty(mapped,'__blindAliasRemap',{value:{original:envelope},enumerable:false});
  return {envelope:mapped,changed};
}
function responseValueProvenance(envelope,jsonPointer,value){
  let original=envelope.__blindAliasRemap?.original||envelope;
  for(const part of jsonPointer.slice(1).split('/')){const key=part.replaceAll('~1','/').replaceAll('~0','~');original=original&&typeof original==='object'&&Object.hasOwn(original,key)?original[key]:undefined;}
  if(original===undefined)throw new Error('A proposed value has no exact preserved response source.');
  const rawValueHash=hash.sha256Value(original),resolved=rawValueHash!==hash.sha256Value(value);
  return {rawValueHash,normalizerUsed:null,...(resolved?{origin:'APPLICATION_RELATIONSHIP_RESOLUTION'}:{})};
}

function disposition(project,type,{stage,rawResponseId,promptId,validationId,proposalId=null,receiptId=null,details={}}){const dispositionId=workflow.allocateInfrastructureId(project,'DISPOSITION','responseDispositions');const history=workflow.addHistory(project,type,{stage,rawResponseId,promptId,validationId,proposalId,...clone(details)});const record={dispositionId,type,jobId:project.job.JOB_ID,stage:Number(stage),rawResponseId,promptId,validationId,proposalId,receiptId,eventSequence:history.eventSequence,deviceTimestamp:history.deviceTimestamp,createdAt:history.deviceTimestamp,...clone(details)};project.projectData.responseDispositions.push(record);return record;}
function referencedRecordHashes(project,envelope){const out={};for(const [collection,list] of Object.entries(envelope.records||{}))for(const record of safe(list)){if(record.targetId){const target=workflow.records(project,collection,{active:true}).find(x=>workflow.recordId(x,collection)===String(record.targetId));if(target)out[`${collection}:${record.targetId}`]=target.recordSha256||target.sha256||hash.recordSha256(target);}for(const [name,ref] of Object.entries(record.relationships||{}))if(ref?.recordId){const expected=schema.RECORD_SCHEMAS[collection]?.relationships?.[name];const target=workflow.records(project,expected,{active:true}).find(x=>workflow.recordId(x,expected)===String(ref.recordId));if(target)out[`${expected}:${ref.recordId}`]=target.recordSha256||target.sha256||hash.recordSha256(target);}}for(const node of [...safe(envelope.records?.proofExpressions).map(record=>record.fields?.PROPOSED_EXPRESSION),...safe(envelope.records?.applicabilityRecords).map(record=>record.fields?.PROPOSED_ACTIVATION_EXPRESSION).filter(Boolean)]){const check=workflow.validateProofExpression(node,{resolveReference:(collection,ref)=>{if(ref?.tempKey)return 'TEMP:'+ref.tempKey;const id=typeof ref==='string'?ref:ref?.recordId,target=workflow.recordsForCurrentScope(project,collection).find(r=>workflow.recordId(r,collection)===id);if(target)out[`${collection}:${id}`]=target.recordSha256||target.sha256||hash.recordSha256(target);return id;}});if(!check.valid)throw new Error(check.reason);}for(const test of safe(envelope.records?.tests))for(const binding of Object.values(test.fields?.EXECUTABLE_INPUT_BINDINGS||{})){const id=typeof binding==='string'?binding:binding?.kind==='CANONICAL_VALUE'?null:binding?.artifactId;if(!id)continue;const artifact=workflow.records(project,'artifacts',{active:true}).find(row=>workflow.recordId(row,'artifacts')===id);if(artifact)out[`artifacts:${id}`]=artifact.recordSha256||artifact.sha256||hash.recordSha256(artifact);}return out;}
function proposalPreconditions(project,envelope,promptRecord,expectedProjectRevision=Number(project.revision||0)){return {projectRevision:Number(expectedProjectRevision),promptEngineVersion:promptRecord?.promptEngineVersion||null,instructionId:promptRecord?.instructionId||promptRecord?.promptId||null,bodySha256:promptRecord?.bodySha256||promptRecord?.sha256||null,contractSha256:promptRecord?.contractSha256||null,contextSignature:promptRecord?.contextSignature||null,scopeSha256:hash.sha256Value(envelope.scope||{}),referencedRecordHashes:referencedRecordHashes(project,envelope)};}
// SAVE_HUMAN_INPUT: an absent, null or empty-string answer, or an empty MULTI_CHOICE array, is unanswered.
function humanAnswerMissing(request,value){return value===undefined||value===null||value===''||(request?.answerType==='MULTI_CHOICE'&&Array.isArray(value)&&value.length===0);}
// Every fallback question of an accepted response becomes one application-owned request record, whichever response type
// carried it. Validation admits only optional questions (blocking:false) inside a DATA_PROPOSAL.
function retainHumanInputRequests(project,proposal,stage,evidenceIds,stamp){for(const request of safe(proposal.humanInputRequests)){project.projectData.humanInputRequests.push({requestId:workflow.allocateInfrastructureId(project,'HUMAN-INPUT-REQUEST','humanInputRequests'),temporaryKey:request.temporaryKey,jobId:project.job.JOB_ID,stage,rawResponseId:proposal.rawResponseId,promptId:proposal.promptId,operation:proposal.envelope.operation,scope:clone(proposal.envelope.scope||{}),question:request.question,whyRequired:request.whyRequired,affectedStageFields:clone(request.affectedStageFields),affectedRecords:clone(request.affectedRecords),answerType:request.answerType,allowedValues:clone(request.allowedValues),blocking:request.blocking!==false,status:'OPEN',evidenceIds:clone(evidenceIds),createdAt:stamp});}}
function validateHumanAnswer(request,value,project){const type=request.answerType;const fail=m=>{const e=new Error(m);e.code='INVALID_HUMAN_ANSWER';e.requestId=request.requestId;throw e;};const missing=humanAnswerMissing(request,value);if(request.blocking!==false&&missing)fail(`Answer is required for ${request.requestId}.`);if(missing)return true;const allowed=safe(request.allowedValues);if(type==='TEXT'||type==='LONG_TEXT'){if(typeof value!=='string'||!value.trim())fail('A non-empty string is required.');}else if(type==='BOOLEAN'){if(typeof value!=='boolean')fail('A Boolean answer is required.');}else if(type==='NUMBER'){if(!schema.isCanonicalNumber(value))fail('An exact numeric answer is required.');}else if(type==='CHOICE'){if(!allowed.includes(value))fail('The answer must be one allowed value.');}else if(type==='MULTI_CHOICE'){if(!Array.isArray(value)||value.some(v=>!allowed.includes(v))||new Set(value).size!==value.length)fail('Every selected answer must be a unique allowed value.');}else if(type==='DATE'){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))fail('An ISO YYYY-MM-DD date is required.');const parsed=new Date(`${value}T00:00:00Z`);if(Number.isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==value)fail('A real ISO YYYY-MM-DD calendar date is required.');}else if(type==='FILE_REFERENCE'){if(typeof value!=='string'||!workflow.records(project,'artifacts',{active:true}).some(a=>workflow.recordId(a,'artifacts')===value))fail('A current canonical artifact ID is required.');}else fail(`Unsupported answer type ${type}.`);return true;}

const PROMPT_TARGET_SCOPE_KEYS=Object.freeze(['iterationId','candidateId','runId','contextId','baselineId','productId','productVersion','deliveryCandidateSetId']);
const samePromptTarget=(a,b)=>Number(a?.stage)===Number(b?.stage)&&String(a?.operation||'COMPLETE')===String(b?.operation||'COMPLETE')&&PROMPT_TARGET_SCOPE_KEYS.every(key=>String(a?.scope?.[key]??'')===String(b?.scope?.[key]??''));

function promptRecordFor(project,prompt){
  if(!prompt)return null;
  const id=prompt.instructionId||prompt.promptId;
  if(!id)return null;
  return safe(project?.projectData?.generatedPrompts).find(record=>(record.instructionId||record.promptId)===id)||null;
}
function operationReservationForPrompt(project,promptRecord){const reservationId=String(promptRecord?.operationReservationId||'');if(!reservationId)return null;return safe(project?.projectData?.operationReservations).find(record=>!record?.invalidatedBy&&workflow.recordId(record,'operationReservations')===reservationId)||null;}
function advanceReservationToResponseStaged(project,promptRecord){const reservation=operationReservationForPrompt(project,promptRecord);if(!reservation)return null;let status=upper(workflow.recordValue(reservation,'STATUS'));if(status==='ORPHANED'){workflow.transitionOperationReservation(reservation,'RESUMED');status='RESUMED';}if(status==='RESERVED'){workflow.transitionOperationReservation(reservation,'EXPORTED');status='EXPORTED';}if(status==='RESUMED'||status==='EXPORTED'){workflow.transitionOperationReservation(reservation,'RESPONSE_STAGED');status='RESPONSE_STAGED';}return reservation;}
function finishReservation(project,promptRecord,status){const reservation=advanceReservationToResponseStaged(project,promptRecord);if(!reservation)return null;const current=upper(workflow.recordValue(reservation,'STATUS'));if(current==='RESPONSE_STAGED'&&status&&status!==current)workflow.transitionOperationReservation(reservation,status);return reservation;}
function replacementPromptOptions(project,{stage,operation,scope,priorPromptId}={}){const prior=promptRecordFor(project,{instructionId:priorPromptId}),options={operation:String(operation||prior?.operation||'COMPLETE'),scope:Object.fromEntries(Object.entries(scope||prior?.scope||{}).filter(([key])=>{const role=schema.STAGE_OPERATION_SCOPE_MATRIX[`${Number(stage)}:${String(operation||prior?.operation||'COMPLETE')}`]?.dimensions[key];return role==='IMMUTABLE_REFERENCE'||role==='TARGET_RESERVED'&&!schema.SCOPE_VERSION_TARGETS[key];}))};if(schema.SEMANTIC_STAGE_OPERATIONS[Number(stage)]){const binding=prior?.contextManifest?.semanticReviewBinding||{};if(schema.SEMANTIC_STAGE_OPERATIONS[Number(stage)].authorOperations.includes(options.operation)&&binding.authorContextId)options.authorContextId=binding.authorContextId;if(schema.SEMANTIC_STAGE_OPERATIONS[Number(stage)].reviewOperations.includes(options.operation)&&binding.reviewerContextId)options.reviewerContextId=binding.reviewerContextId;}return globalThis.closedLoopPromptEngine.deferredDefinitionCorrectionPromptOptions(project,Number(stage),options,{priorPromptId});}
function createReplacementPrompt(project,{stage,operation,scope,priorPromptId}={}){const promptEngine=globalThis.closedLoopPromptEngine;if(!promptEngine?.reserveAndBuildPromptRecord)throw new Error('Reservation-bound replacement prompt generation is unavailable.');const prior=promptRecordFor(project,{instructionId:priorPromptId}),priorReservation=operationReservationForPrompt(project,prior),owningTabInstance=String(workflow.recordValue(priorReservation,'OWNING_TAB_INSTANCE')||'APPLICATION');return promptEngine.reserveAndBuildPromptRecord(project,Number(stage),replacementPromptOptions(project,{stage,operation,scope,priorPromptId}),{owningTabInstance,generatedAt:now()}).prompt;}
const RETURNED_FILE_RETRYABLE_VALIDATION_CODES=Object.freeze(['MISSING_REQUIRED_ATTACHMENT','ATTACHMENT_SLOT_REQUIRED','DUPLICATE_ATTACHMENT_SLOT','UNKNOWN_ATTACHMENT_SLOT','ATTACHMENT_FILENAME_MISMATCH','ATTACHMENT_MEDIA_TYPE_MISMATCH','ATTACHMENT_BYTE_SIZE_MISMATCH','ATTACHMENT_SHA256_MISMATCH','RETURNED_ARTIFACT_BYTES_UNVERIFIED','UNRESOLVED_EVIDENCE_ATTACHMENT']);
const RETURNED_FILE_PRIMARY_VALIDATION_CODES=Object.freeze(['MISSING_REQUIRED_ATTACHMENT','ATTACHMENT_SLOT_REQUIRED','DUPLICATE_ATTACHMENT_SLOT','UNKNOWN_ATTACHMENT_SLOT','ATTACHMENT_FILENAME_MISMATCH','ATTACHMENT_MEDIA_TYPE_MISMATCH','ATTACHMENT_BYTE_SIZE_MISMATCH','ATTACHMENT_SHA256_MISMATCH','RETURNED_ARTIFACT_BYTES_UNVERIFIED']);
function validationAwaitsReturnedFiles(validation){const errors=safe(validation?.issues).filter(item=>upper(item?.severity||'ERROR')!=='WARNING');return errors.length>0&&errors.every(item=>RETURNED_FILE_RETRYABLE_VALIDATION_CODES.includes(String(item?.code||'')))&&errors.some(item=>RETURNED_FILE_PRIMARY_VALIDATION_CODES.includes(String(item?.code||'')));}

// A response may reference a slot but cannot create its authority. The exact
// instruction and current reservation issued these identities before transport.
function attachmentSlotPlan(project,envelope,promptRecord){
  const prompt=promptRecordFor(project,promptRecord),identity=envelope?.promptIdentity;
  if(!prompt||String(envelope?.jobId)!==String(project.job.JOB_ID)||Number(envelope?.stage)!==Number(prompt.stage)||!identity||identity.instructionId!==prompt.instructionId||identity.bodySha256!==prompt.bodySha256||identity.contractSha256!==prompt.contractSha256||identity.contextSignature!==prompt.contextSignature)throw new Error('Attachment slots require the exact saved project/stage/prompt identity.');
  const declarations=safe(envelope.attachments),error=(code,message)=>{throw Object.assign(new Error(message),{code});};
  if(!declarations.length&&!prompt.transportBindingRequired)return [];
  if(!prompt.transportBindingRequired||!prompt.packageId||!prompt.operationReservationId)error('ATTACHMENT_CONTRACT_MISSING','Returned files require attachment slots from an exported reservation-bound instruction. Prepare a new instruction; no slots are issued from this response.');
  const manifest=globalThis.closedLoopPromptEngine.promptFileManifest(prompt),issued=safe(manifest.attachmentSlots).filter(slot=>slot.role!=='STRUCTURED_RESPONSE');
  if(!issued.length)error('ATTACHMENT_CONTRACT_MISSING','This instruction has no issued returned-file slots. Export a new reserved instruction.');
  const seen=new Set(),keys=new Set(),slots=[];
  for(const attachment of declarations){
    if(!object(attachment)||!String(attachment.temporaryKey||'').trim()||keys.has(attachment.temporaryKey))error('INVALID_ATTACHMENT_SLOT_PLAN','Attachment declarations require unique temporary keys.');
    keys.add(attachment.temporaryKey);
    if(typeof attachment.attachmentSlotId!=='string'||!attachment.attachmentSlotId)error('ATTACHMENT_SLOT_REQUIRED','Copy the application-issued attachmentSlotId from this instruction manifest.');
    const definition=issued.find(slot=>slot.attachmentSlotId===attachment.attachmentSlotId);
    if(!definition)error('UNKNOWN_ATTACHMENT_SLOT','The declared returned slot does not belong to this instruction, package and reservation.');
    if(seen.has(definition.attachmentSlotId))error('DUPLICATE_ATTACHMENT_SLOT','A returned slot may be declared only once.');
    seen.add(definition.attachmentSlotId);
    if(attachment.role!==definition.role)error('ATTACHMENT_ROLE_MISMATCH','The returned role must equal the role in the issued slot contract.');
    slots.push({...definition,contractRequired:definition.required,required:true,temporaryKey:attachment.temporaryKey,filename:attachment.filename,mediaType:attachment.mediaType,byteSize:attachment.byteSize,sha256:attachment.sha256});
  }
  if(envelope.responseType==='DATA_PROPOSAL'&&issued.some(slot=>slot.required&&!seen.has(slot.attachmentSlotId)))error('MISSING_REQUIRED_ATTACHMENT_DECLARATION','A successful response must declare every required issued output slot. Return a corrected response, or a truthful BLOCKED/EXECUTION_FAILED response if the output could not be produced.');
  return slots;
}
// A device or external service may add a duplicate-name suffix to the transport
// name of a returned file ("name 2.txt", "name (1).txt"). The transport name is
// a claim. The issued slot, the preserved response declaration bound to it, and
// the application-computed byte size and digest establish the exact member, which
// then keeps its declared canonical path. Any other rename, and a suffixed name
// whose bytes differ, keeps its transport name and is refused by validation.
const DUPLICATE_NAME_SUFFIX_FORMS=String.raw`(?: ?\([1-9][0-9]{0,3}\)|[ _-][1-9][0-9]{0,3}| copy(?: [1-9][0-9]{0,3})?| - Copy(?: \([1-9][0-9]{0,3}\))?)`;
const DUPLICATE_NAME_SUFFIX=new RegExp('^'+DUPLICATE_NAME_SUFFIX_FORMS+'$'),DUPLICATE_SUFFIXED_NAME=new RegExp(DUPLICATE_NAME_SUFFIX_FORMS+String.raw`(?:\.[^/]*)?$`);
function duplicateSuffixTransportName(transportName,declaredName){
  if(typeof transportName!=='string'||typeof declaredName!=='string'||transportName.length<=declaredName.length)return false;
  // The suffix sits at the end of the name or immediately before an extension.
  for(let at=declaredName.length,first=declaredName.lastIndexOf('/')+1;at>first;at--){
    if(at<declaredName.length&&declaredName[at]!=='.')continue;
    const head=declaredName.slice(0,at),tail=declaredName.slice(at);
    if(transportName.startsWith(head)&&transportName.endsWith(tail)&&DUPLICATE_NAME_SUFFIX.test(transportName.slice(head.length,transportName.length-tail.length)))return true;
  }
  return false;
}
function returnedSlotFilename(project,{rawResponseId,attachmentSlotId,transportName,byteSize,sha256}={}){
  // A name with no suffix form needs no slot plan: it is exact or it is refused.
  if(typeof transportName!=='string'||!DUPLICATE_SUFFIXED_NAME.test(transportName))return transportName;
  try{
    const raw=findRaw(project,rawResponseId);
    if(!raw||typeof attachmentSlotId!=='string'||!attachmentSlotId||hash.rawResponseSha256(raw.completeRawResponse)!==raw.sha256)return transportName;
    const prompt=promptRecordFor(project,{instructionId:raw.promptInstructionId}),slot=attachmentSlotPlan(project,strictParse(raw.completeRawResponse,{limits:schema.responseResourceLimitsForPrompt(prompt),responseContract:true}),prompt).find(row=>row.attachmentSlotId===attachmentSlotId);
    if(!slot||!duplicateSuffixTransportName(transportName,slot.filename)||!Number.isSafeInteger(byteSize)||byteSize!==slot.byteSize||!/^[0-9a-f]{64}$/.test(String(sha256))||sha256!==String(slot.sha256||'').toLowerCase()||slot.expectedDigest&&slot.expectedDigest!==sha256)return transportName;
    hash.normalizeFilename(slot.filename,{allowPath:true});
    return slot.filename;
  }catch{return transportName;}
}
// The declared media type and the type a device reports are both claims; the
// issued slot states what is allowed and the bytes are verified by size and
// digest. The two claims conflict only where each names a specific, different
// type: a device that reports no type (stored as application/octet-stream), a
// parameter such as charset, or letter case is not a conflict.
function mediaTypeClaimsAgree(declared,selected){
  const claim=value=>{const essence=String(value??'').split(';')[0].trim().toLowerCase();return essence==='application/octet-stream'?'':essence;},left=claim(declared),right=claim(selected);
  return !left||!right||left===right;
}
// The primary response has the same device-claim rules as any other slot.
// Check before duplicate reuse and again during proposal precommit validation.
function responseMediaTypeAllowed(mediaType){return mediaTypeClaimsAgree('application/json',mediaType);}
function responseMediaClaimsAgree(raw){
  return responseMediaTypeAllowed(raw?.responseMediaType)&&responseMediaTypeAllowed(raw?.transport?.mediaType);
}
// Extracted ZIP members remain untrusted transport. The existing prompt,
// response envelope and issued slots establish their exact logical mapping;
// canonical proposal admission still runs separately after bytes commit.
async function validateInboundResponseArchive(project,{archive,members,promptRecord}={}){
 const contract=schema.inboundResponseArchiveContractForLimits(schema.responseResourceLimitsForPrompt(promptRecord)),limits=contract.limits,error=(code,message)=>{throw Object.assign(new Error(message),{code});};
 if(!archive||archive.mediaType!=='application/zip'||archive.parserVersion!==contract.parserVersion||!Number.isSafeInteger(archive.byteSize)||archive.byteSize<0||archive.byteSize>limits.maxArchiveBytes||!/^[a-f0-9]{64}$/.test(String(archive.sha256||'')))error('INBOUND_ARCHIVE_IDENTITY_INVALID','The original archive must have its observed byte size and SHA-256.');
 if(!Array.isArray(members)||members.length<2||members.length>limits.maxEntries)error('INBOUND_ARCHIVE_MEMBER_COUNT','The archive must contain manifest.json, response.json and only the declared returned files.');
 const paths=members.map(member=>member?.canonicalPath);let identities;
 try{identities=hash.normalizeFilenameSet(paths);}catch(cause){error('INBOUND_ARCHIVE_PATH_INVALID',cause.message);}
 if(paths.some((path,index)=>typeof path!=='string'||identities[index].canonicalPath!==path||new TextEncoder().encode(path).byteLength>limits.maxFilenameBytes||path.split('/').length>limits.maxPathDepth))error('INBOUND_ARCHIVE_PATH_INVALID','Archive members must retain their canonical logical paths.');
 const byPath=new Map(members.map(member=>[member.canonicalPath,member]));let total=0;
 for(const member of members){if(!(member.blob instanceof Blob)||!Number.isSafeInteger(member.byteSize)||member.byteSize!==member.blob.size||member.byteSize>schema.inboundResponseMemberByteLimit(contract,member.canonicalPath)||!/^[a-f0-9]{64}$/.test(String(member.sha256||'')))error('INBOUND_ARCHIVE_MEMBER_IDENTITY_INVALID','An extracted member lacks verified exact byte metadata.');total+=member.byteSize;}
 if(!Number.isSafeInteger(total)||total>limits.maxExpandedBytes)error('INBOUND_ARCHIVE_EXPANSION_LIMIT','Expanded archive bytes exceed the published limit.');
 const manifestMember=byPath.get(contract.manifestFilename),responseMember=byPath.get(contract.responseFilename);
 if(!manifestMember||!responseMember)error('INBOUND_ARCHIVE_REQUIRED_MEMBER','The archive requires manifest.json and response.json.');
 if(manifestMember.byteSize>limits.maxManifestBytes||responseMember.byteSize>limits.maxResponseBytes)error('INBOUND_ARCHIVE_CONTROL_SIZE_LIMIT','The manifest or response exceeds its published byte limit.');
 const decode=async member=>{try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await hash.readWithDeadline(member.blob.arrayBuffer(),'Reading inbound archive '+member.canonicalPath));}catch(cause){error('INBOUND_ARCHIVE_UTF8_INVALID',cause.message);}};
 if(await hash.sha256Bytes(manifestMember.blob)!==manifestMember.sha256)error('INBOUND_ARCHIVE_MEMBER_BYTES_MISMATCH','Actual manifest bytes differ from their extracted identity.');
 const manifest=strictParse(await decode(manifestMember),{limits:{...schema.DEFAULT_RESOURCE_LIMITS,maxRawResponseBytes:limits.maxManifestBytes}}),shape=schema.validateInboundResponseManifest(manifest);
 if(!shape.valid)error('INBOUND_ARCHIVE_MANIFEST_INVALID',shape.issues.join(' | '));
 const {packageManifestSha256,...preimage}=manifest,manifestSha256=hash.sha256Value(preimage);
 if(packageManifestSha256!==manifestSha256)error('INBOUND_ARCHIVE_MANIFEST_HASH_MISMATCH','Recalculate packageManifestSha256 from the canonical manifest with only that field omitted.');
 const prompt=promptRecordFor(project,promptRecord);
 if(!prompt||prompt.invalidatedBy||prompt.jobId!==project?.job?.JOB_ID)error('INBOUND_ARCHIVE_PROMPT_UNAVAILABLE','Use the exact saved, noninvalidated instruction for this project.');
 const issued=globalThis.closedLoopPromptEngine.promptFileManifest(prompt);
 for(const key of ['contractProfileId','jobId','stage','operation','packageId','operationReservationId','challengeNonce']){const expected=key==='jobId'?prompt.jobId:issued[key];if(manifest[key]!==expected)error('INBOUND_ARCHIVE_TRANSPORT_MISMATCH','Inbound manifest '+key+' does not match the saved instruction.');}
 if(hash.sha256Value(manifest.promptIdentity)!==hash.sha256Value(issued.promptIdentity)||hash.sha256Value(manifest.scope)!==hash.sha256Value(issued.scope))error('INBOUND_ARCHIVE_PROMPT_BINDING_MISMATCH','Echo the exact issued promptIdentity and public scope.');
 const envelope=strictParse(/* A byte-order mark on the response member is rejected by the response validator after the member is staged and preserved, not by this container check. */(await decode(responseMember)).replace(/^\uFEFF/,''),{limits:{...schema.DEFAULT_RESOURCE_LIMITS,maxRawResponseBytes:limits.maxResponseBytes},responseContract:true});
 if(!object(envelope))error('INBOUND_ARCHIVE_RESPONSE_BINDING_MISMATCH','response.json must contain one response object.');
 for(const key of ['contractProfileId','jobId','stage','operation','packageId','operationReservationId','challengeNonce'])if(envelope[key]!==manifest[key])error('INBOUND_ARCHIVE_RESPONSE_BINDING_MISMATCH','response.json '+key+' differs from its inbound manifest.');
 if(!object(envelope)||!object(envelope.promptIdentity)||!object(envelope.scope)||envelope.schema!==schema.RESPONSE_SCHEMA||hash.sha256Value(envelope.promptIdentity)!==hash.sha256Value(manifest.promptIdentity)||hash.sha256Value(envelope.scope)!==hash.sha256Value(manifest.scope))error('INBOUND_ARCHIVE_RESPONSE_BINDING_MISMATCH','response.json must echo the same response schema, exact promptIdentity and scope.');
 const slots=attachmentSlotPlan(project,envelope,prompt),responseSlot=issued.attachmentSlots.find(slot=>slot.role==='STRUCTURED_RESPONSE'),seenSlots=new Set(),seenPaths=new Set(),files=[];let attachmentBytes=0;
 if(manifest.members.length!==members.length-1)error('INBOUND_ARCHIVE_MANIFEST_MEMBERS_MISMATCH','List every returned member exactly once; manifest.json itself is excluded.');
 for(const member of manifest.members){
  if(member.canonicalPath===contract.manifestFilename||seenPaths.has(member.canonicalPath)||seenSlots.has(member.attachmentSlotId))error('INBOUND_ARCHIVE_DUPLICATE_MEMBER','Each member path and issued slot may occur only once.');seenPaths.add(member.canonicalPath);seenSlots.add(member.attachmentSlotId);
  const actual=byPath.get(member.canonicalPath);if(!actual)error('INBOUND_ARCHIVE_MISSING_MEMBER','A manifest member is absent: '+safeDiagnosticText(member.canonicalPath));
  if(member.byteSize!==actual.byteSize||member.sha256!==actual.sha256||await hash.sha256Bytes(actual.blob)!==member.sha256)error('INBOUND_ARCHIVE_MEMBER_BYTES_MISMATCH','Actual member bytes differ from their inbound declaration: '+safeDiagnosticText(member.canonicalPath));
  if(member.attachmentSlotId===responseSlot?.attachmentSlotId){if(member.canonicalPath!==contract.responseFilename||member.filename!==contract.responseFilename||member.role!==responseSlot.role||member.mediaType!=='application/json'||member.byteSize>responseSlot.maximumSize)error('INBOUND_ARCHIVE_RESPONSE_SLOT_MISMATCH','The structured response must occupy response.json and its exact issued JSON slot.');continue;}
  const slot=slots.find(row=>row.attachmentSlotId===member.attachmentSlotId);if(!slot)error('INBOUND_ARCHIVE_UNKNOWN_SLOT','An archive member is not declared in response.json for a current issued returned slot.');
  if(member.role!==slot.role||member.filename!==slot.filename||member.mediaType!==slot.mediaType||member.byteSize!==slot.byteSize||member.sha256!==String(slot.sha256).toLowerCase())error('INBOUND_ARCHIVE_ATTACHMENT_MISMATCH','Manifest and response attachment identity differ for '+safeDiagnosticText(member.filename)+'.');
  try{hash.normalizeFilename(member.filename,{allowPath:true});}catch(cause){error('INBOUND_ARCHIVE_ATTACHMENT_FILENAME_INVALID',cause.message);}
  if(!/^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+(?:\s*;[^\r\n]*)?$/.test(member.mediaType))error('INBOUND_ARCHIVE_MEDIA_TYPE_INVALID','An attachment media type must be a valid MIME claim.');
  const type=member.mediaType.split(';')[0].trim().toLowerCase();
  if(member.byteSize>slot.maximumSize||slot.expectedDigest&&slot.expectedDigest!==member.sha256||!slot.allowedMediaTypes.some(allowed=>allowed==='*/*'||allowed.toLowerCase()===type||allowed.endsWith('/*')&&type.startsWith(allowed.slice(0,-1).toLowerCase()))||slot.filenameRule.kind==='EXACT_PATH'&&member.filename!==slot.filenameRule.canonicalPath)error('INBOUND_ARCHIVE_SLOT_CONTRACT_MISMATCH','The member violates its issued media, filename, byte or digest constraint.');
  attachmentBytes+=member.byteSize;files.push({attachmentSlotId:member.attachmentSlotId,blob:new Blob([actual.blob],{type:member.mediaType}),filename:member.filename,mediaType:member.mediaType,byteSize:member.byteSize,sha256:member.sha256});
 }
 if(!seenSlots.has(responseSlot?.attachmentSlotId)||files.length!==slots.length||slots.some(slot=>!seenSlots.has(slot.attachmentSlotId)))error('INBOUND_ARCHIVE_MISSING_SLOT','Every declared returned slot and the structured response slot require exactly one member.');
 if(attachmentBytes>schema.RETURNED_FILE_LIMITS.maxTotalBytes||files.length>limits.maxAttachments)error('INBOUND_ARCHIVE_ATTACHMENT_LIMIT','Returned file count or bytes exceed the published operation limit.');
 try{hash.normalizeFilenameSet(files.map(file=>file.filename));}catch(cause){error('INBOUND_ARCHIVE_ATTACHMENT_FILENAME_COLLISION',cause.message);}
 return {response:{blob:new Blob([responseMember.blob],{type:'application/json'}),filename:contract.responseFilename,mediaType:'application/json'},files,manifestSha256,manifest};
}

function bindAttachmentSlots(project,{rawResponseId,files=[]}={}){
  const next=clone(project);workflow.ensureShape(next);const raw=findRaw(next,rawResponseId);
  if(!raw||!['PRESERVED','VALIDATION_FAILED'].includes(raw.status))throw new Error('Only an unaccepted preserved response may receive returned files.');
  if(hash.rawResponseSha256(raw.completeRawResponse)!==raw.sha256)throw new Error('Preserved response bytes failed integrity verification.');
  const prompt=promptRecordFor(next,{instructionId:raw.promptInstructionId}),slots=attachmentSlotPlan(next,strictParse(raw.completeRawResponse,{limits:schema.responseResourceLimitsForPrompt(prompt),responseContract:true}),prompt),ids=new Set(slots.map(slot=>slot.attachmentSlotId)),seen=new Set(),artifacts=new Set();
  for(const file of safe(files)){
    if(!ids.has(file?.attachmentSlotId)||seen.has(file.attachmentSlotId)||!file.artifactId||artifacts.has(file.artifactId))throw new Error('Returned files require one explicit, unique current slot and artifact identity per selection.');
    workflow.assertArtifactAllocation(next,String(file.artifactId));seen.add(file.attachmentSlotId);artifacts.add(file.artifactId);
  }
  raw.files=clone(files);
  workflow.addHistory(next,'RETURNED_FILES_SLOT_MAPPED',{stage:raw.stage,rawResponseId:raw.rawResponseId,promptInstructionId:raw.promptInstructionId,rawResponseSha256:raw.sha256,files:clone(files)});
  return {project:next,rawRecord:raw,slots};
}

function restoredCandidateBinding(project,{proposal=null,rawResponseId=null,rawSha256=null,promptRecord=null}={}){
  const recovery=project.restoredCandidates;
  if(!recovery||recovery.activationId!==project.historyActivationId||Number(recovery.activationRevision)!==Number(project.revision))return null;
  if(!proposal&&rawResponseId){
    const raw=findRaw(project,rawResponseId),binding=recovery.rawResponses?.[rawResponseId]||recovery.selectedFiles?.[raw?.transport?.recoverySelectionArtifactId];
    const promptId=promptRecord?.instructionId||promptRecord?.promptId||raw?.promptInstructionId,activePrompt=safe(project.projectData.generatedPrompts).find(row=>(row.instructionId||row.promptId)===promptId&&!row.invalidatedBy);
    if(raw&&binding&&activePrompt&&raw.sha256===binding.rawSha256&&hash.sha256Text(raw.completeRawResponse)===binding.rawSha256&&(!rawSha256||rawSha256===binding.rawSha256)&&promptId===binding.promptId&&(!binding.stage||Number(raw.stage)===Number(binding.stage)))return binding;
  }
  if(Number(recovery.activationRevision)!==Number(project.revision))return null;
  const candidate=proposal||safe(project.projectData.responseProposals).find(row=>row.rawResponseId===rawResponseId&&row.status==='PENDING_OPERATOR_REVIEW');
  const binding=candidate&&recovery.proposals?.[candidate.proposalId],raw=candidate&&findRaw(project,candidate.rawResponseId);
  if(!binding||binding.proposalSha256!==hash.sha256Value(candidate)||!raw||raw.sha256!==binding.rawSha256||hash.sha256Text(raw.completeRawResponse)!==binding.rawSha256||binding.rawResponseId!==raw.rawResponseId||(rawSha256&&rawSha256!==binding.rawSha256)||(promptRecord&&(promptRecord.instructionId||promptRecord.promptId)!==binding.promptId))return null;
  return binding;
}
// Result reuse is keyed by the complete logical slot/byte input, not only JSON.
// Artifact allocation IDs are custody provenance: reselecting the same bytes in
// the same slot does not create different response content.
function returnedFileInputIdentity(files){
  return safe(files).map(file=>({attachmentSlotId:String(file?.attachmentSlotId||''),filename:String(file?.name||file?.filename||''),mediaType:String(file?.type||file?.mediaType||''),byteSize:Number(file?.size??file?.byteSize),sha256:String(file?.sha256||'').toLowerCase()})).sort((a,b)=>{const left=hash.stableStringify(a),right=hash.stableStringify(b);return left<right?-1:left>right?1:0;});
}
// A repeated transfer retains its own raw bytes but points at the original
// validation/proposal/receipt. It cannot invalidate that same proposal during
// precommit revalidation. Other duplicate responses still reject below.
function isRecordedResponseRetry(project,record,rawResponseId){
  if(!rawResponseId||record.status!=='DUPLICATE_RESPONSE'||record.duplicateOfRawResponseId!==rawResponseId)return false;
  const original=findRaw(project,rawResponseId);
  return Boolean(original&&typeof original.receiptId==='string'&&original.receiptId&&typeof original.validationId==='string'&&original.validationId&&record.receiptId===original.receiptId&&record.validationId===original.validationId&&(record.proposalId??null)===(original.proposalId??null));
}
function sameReturnedFileInput(project,record,files){
  if(!responseMediaClaimsAgree(record))return false;
  const slots=new Set(),artifacts=new Set();
  for(const file of safe(files)){const id=String(file?.artifactId||file?.id||'');if(!file?.attachmentSlotId||slots.has(file.attachmentSlotId)||!id||artifacts.has(id))return false;try{workflow.assertArtifactAllocation(project,id);}catch{return false;}slots.add(file.attachmentSlotId);artifacts.add(id);}
  if(hash.sha256Value(returnedFileInputIdentity(record?.files))!==hash.sha256Value(returnedFileInputIdentity(files)))return false;
  const priorValidation=record?.validationId?findValidation(project,record.validationId):null;
  // Availability is a material validation input only for an unresolved byte
  // failure. Exact successful receipts retain their existing content identity.
  if(priorValidation?.valid===false&&validationAwaitsReturnedFiles(priorValidation)&&safe(priorValidation.issues).some(item=>item.code==='RETURNED_ARTIFACT_BYTES_UNVERIFIED')&&safe(files).length){
    const verified=safe(files).every(file=>{try{verifiedReturnedArtifactOptions(project,file,{stage:Number(record.stage),rawResponseId:record.rawResponseId,scope:record.promptScope||{}});return true;}catch(error){if(error?.code==='RETURNED_ARTIFACT_BYTES_UNVERIFIED')return false;throw error;}});
    if(verified)return false;
  }
  return true;
}

// Diagnose malformed identity values before any operation lookup, comparison,
// or interpolation can coerce an untrusted JSON object. Missing identities keep
// the existing missing/stale diagnostics below; present values obey the same
// published echo types used by the semantic validator.
function responseIdentityTypeIssues(envelope){
  const issues=[],check=(value,definitions,path)=>{for(const [key,definition] of Object.entries(definitions))if(value[key]!==undefined)validateValue(definition,value[key],path+'/'+key,issues);};
  check(envelope,schema.RESPONSE_ECHO_CONTRACT.envelopeFields,'');
  if(object(envelope.promptIdentity))check(envelope.promptIdentity,schema.RESPONSE_ECHO_CONTRACT.promptIdentityFields,'/promptIdentity');
  check(envelope,schema.RESPONSE_ECHO_CONTRACT.reservationIdentityFields,'');
  return issues;
}
// Type errors must stop before semantic consumers coerce identities or labels.
// Keep the original JSON and use the existing field/identity contracts; this
// pass neither normalizes values nor supplies missing producer data.
function recordRequiredFieldIssues(collection,record,path){
  const definition=schema.RECORD_SCHEMAS[collection],issues=[];
  for(const required of collection==='sourceSearchContracts'?[]:schema.recordResponseRequiredFields(collection)){
    if(definition?.fieldDefinitions[required]?.producer!==schema.PRODUCER.AGENT)continue;
    const value=record.fields[required];
    if(value===undefined||value===null||requiredStringEmpty(value,collection,required)||(Array.isArray(value)&&!value.length))issues.push(issue('MISSING_REQUIRED_FIELD',`${path}/fields/${pointerEscape(required)}`,`${required} is required.`));
  }
  return issues;
}
// Physical counts are checked before traversing malformed arrays. For arrays
// larger than the former diagnostic population, stop at the first malformed
// row instead of allocating an error object for every copy. Exact raw bytes
// remain recorded; this never admits a partial or unexamined valid response.
function responsePhysicalShapeIssues(envelope,limits){
  for(const [collection,rows]of Object.entries(object(envelope.records)?envelope.records:{})){
    if(!Array.isArray(rows))continue;
    const path='/records/'+pointerEscape(collection);
    if(rows.length>limits.maxRecordsPerCollection)return [issue('RESOURCE_LIMIT_EXCEEDED',path,'Record count cannot fit valid row syntax within the application-bound response byte limit.')];
    if(rows.length<=schema.DEFAULT_RESOURCE_LIMITS.maxRecordsPerCollection)continue;
    for(const [index,row]of rows.entries()){
      const rowPath=path+'/'+index;
      if(!object(row))return [issue('INVALID_RECORD',rowPath,'Each record proposal must be an object.')];
      if(!validResponseIdentity(row,schema.RESPONSE_RECORD_IDENTITY_CONTRACT))return [issue('INVALID_RECORD_IDENTITY',rowPath,'Provide exactly one present tempKey or targetId member containing a nonempty STRING with its exact published identity.')];
      if(!object(row.fields))return [issue('INVALID_RECORD_FIELDS',rowPath+'/fields','fields must be an object.')];
      if(schema.RECORD_SCHEMAS[collection]){const missing=recordRequiredFieldIssues(collection,row,rowPath);if(missing.length)return missing;}
    }
  }
  if(Array.isArray(envelope.evidence)){
    if(envelope.evidence.length>limits.maxEvidenceRecords)return [issue('RESOURCE_LIMIT_EXCEEDED','/evidence','Evidence count cannot fit valid row syntax within the application-bound response byte limit.')];
    if(envelope.evidence.length>schema.DEFAULT_RESOURCE_LIMITS.maxEvidenceRecords)for(const [index,row]of envelope.evidence.entries()){
      const path='/evidence/'+index;
      if(!object(row))return [issue('INVALID_EVIDENCE',path,'Evidence must be an object.')];
      if(!validResponseIdentity({tempKey:row.temporaryKey},schema.RESPONSE_RECORD_IDENTITY_CONTRACT))return [issue('MISSING_TEMPORARY_KEY',path+'/temporaryKey','A valid response-local temporary key is required.')];
      for(const [name,mapping]of Object.entries(schema.RESPONSE_EVIDENCE_FIELD_MAP))if(mapping.required&&(row[name]===undefined||typeof row[name]==='string'&&!row[name].trim()))return [issue('MISSING_EVIDENCE_FIELD',path+'/'+name,name+' is required.')];
    }
  }
  return [];
}
function responseNestedTypeIssues(envelope,stage,promptRecord,issues=[]){
  const string=schema.RESPONSE_ECHO_CONTRACT.envelopeFields.jobId;
  const check=(value,definitions,path)=>{if(!object(value))return;for(const [key,definition]of Object.entries(definitions||{}))if(Object.hasOwn(value,key)){let typeCount=0;const fieldPath=path+'/'+pointerEscape(key),typeIssues={push(...items){for(const item of items)if(['WRONG_VALUE_TYPE','PROHIBITED_NULL'].includes(item.code)){typeCount++;issues.push(item);}}};validateValue(definition,value[key],fieldPath,typeIssues,{maxTextFieldLength:Infinity,rejectPlaceholder:false});if(typeCount&&definition.producer&&!schema.authorizeMutation({fieldDefinition:definition,actor:'AGENT',mutationType:'RESPONSE_INGESTION'}).authorized)issues.push(issue('FIELD_OWNERSHIP_VIOLATION',fieldPath,`${key} is owned by ${definition.producer}; the agent cannot set it.`));}};
  const carriers=schema.CARRIER_FIELD_CONTRACTS.objects.responseEnvelope.fieldDefinitions;
  check(envelope,Object.fromEntries(['promptIdentity','scope','stageData','records','humanInputRequests','humanAuthorityCandidates','evidence','unresolved','warnings','attachments'].map(key=>[key,carriers[key]])),'');
  check(envelope.scope,Object.fromEntries(RESPONSE_SCOPE_KEYS.map(key=>[key,key==='projectRevision'?schema.RESPONSE_ECHO_CONTRACT.envelopeFields.stage:string])),'/scope');
  for(const key of schema.STAGE_OPERATION_SCOPE_MATRIX[`${stage}:${promptRecord?.operation}`]?.requiredDimensions||[])if(object(envelope.scope)&&Object.hasOwn(envelope.scope,key)&&typeof envelope.scope[key]!=='string')issues.push(issue('MISSING_REQUIRED_SCOPE','/scope/'+key,`Required operation scope ${key} is missing or unresolved.`));
  for(const key of RESPONSE_SCOPE_KEYS)if(issues.some(item=>item.path==='/scope/'+key)&&JSON.stringify(envelope.scope?.[key]??null)!==JSON.stringify(promptRecord?.scope?.[key]??null))issues.push(issue('STALE_SCOPE','/scope/'+key,`Scope ${key} does not match the controlling prompt.`));
  const keys={attachments:ATTACHMENT_KEYS,evidence:EVIDENCE_KEYS,humanInputRequests:QUESTION_KEYS,humanAuthorityCandidates:HUMAN_AUTHORITY_CANDIDATE_KEYS,unresolved:UNRESOLVED_KEYS,warnings:WARNING_KEYS};
  const shapes={temporaryKey:string,affectedStageFields:{valueType:'STRING_ARRAY',nullable:false},affectedRecords:{valueType:'STRING_ARRAY',nullable:false},allowedValues:{valueType:'STRING_ARRAY',nullable:false},blocking:{valueType:'BOOLEAN',nullable:false},required:{valueType:'BOOLEAN',nullable:false},byteSize:{valueType:'INTEGER',nullable:false},sourceRef:{valueType:'OBJECT',nullable:false},attachmentRef:{valueType:'OBJECT',nullable:false},value:{valueType:'JSON',nullable:true}};
  const reference=(value,path,code='INVALID_RELATIONSHIP_REFERENCE')=>{if(value===undefined)return;if(object(value))check(value,Object.fromEntries(schema.RESPONSE_RELATIONSHIP_REFERENCE_KEYS.map(key=>[key,string])),path);if(!validResponseIdentity(value))issues.push(issue(code,path,'Provide exactly one present tempKey or recordId member containing a nonempty STRING with its exact published identity.'));};
  for(const [family,names]of Object.entries(keys))for(const [index,value]of safe(envelope[family]).entries()){
    const path='/'+family+'/'+index;
    const definitions={...Object.fromEntries(names.filter(key=>key!=='notes'&&key!=='byteSize'&&(key!=='allowedValues'||['CHOICE','MULTI_CHOICE'].includes(value?.answerType))).map(key=>[key,shapes[key]||string])),...schema.RESPONSE_NESTED_FIELD_CONTRACTS[family]};
    if(family==='evidence')for(const [name,mapping]of Object.entries(schema.RESPONSE_EVIDENCE_FIELD_MAP))definitions[name]=schema.RECORD_SCHEMAS.evidenceRecords.fieldDefinitions[mapping.canonicalField];
    if(family==='attachments')Object.assign(definitions,{attachmentSlotId:schema.ATTACHMENT_SLOT_CONTRACT.fieldDefinitions.attachmentSlotId,role:schema.ATTACHMENT_SLOT_CONTRACT.fieldDefinitions.role,required:schema.ATTACHMENT_SLOT_CONTRACT.fieldDefinitions.required,filename:schema.RECORD_SCHEMAS.artifacts.fieldDefinitions.FILENAME,sha256:schema.RECORD_SCHEMAS.artifacts.fieldDefinitions.SHA256,mediaType:schema.CARRIER_FIELD_CONTRACTS.objects.handoffMember.fieldDefinitions.mediaType});
    check(value,definitions,path);
    if(family==='humanAuthorityCandidates'&&value?.authorityClass==='HUMAN_DECISION'){
      if(Object.hasOwn(value,'decisionPurpose')&&typeof value.decisionPurpose!=='string')issues.push(issue('INVALID_HUMAN_DECISION_PURPOSE',path+'/decisionPurpose','decisionPurpose must be a STRING containing exactly one published controlled human-decision purpose; no coercion, trimming, or case normalization is performed.'));
      if(['targetFamily','targetId'].some(key=>Object.hasOwn(value,key)&&typeof value[key]!=='string'))issues.push(issue('INVALID_HUMAN_DECISION_TARGET_IDENTITY',path+'/targetId','A HUMAN_DECISION target must match the published humanDecisionTargetContract and exact current application-provided subject. Correct the controlled target; use HUMAN only when the answer is an ordinary human fact or preference.'));
    }
    if(family==='attachments'&&object(value)&&Object.hasOwn(value,'filename')&&typeof value.filename!=='string')issues.push(issue('INVALID_ATTACHMENT_FILENAME',path+'/filename','filename must be a string.'));
    if(family==='evidence'&&object(value)){reference(value.sourceRef,path+'/sourceRef','INVALID_EVIDENCE_SOURCE_REF');reference(value.attachmentRef,path+'/attachmentRef','INVALID_EVIDENCE_ATTACHMENT_REF');}
  }
  if(object(envelope.stageData))check(envelope.stageData,schema.STAGE_FIELDS[stage],'/stageData');
  if(object(envelope.records))for(const [family,rows]of Object.entries(envelope.records)){
    const path='/records/'+pointerEscape(family),found=[];validateValue({valueType:'OBJECT_ARRAY',nullable:false},rows,path,found);issues.push(...found);
    if(!Object.hasOwn(schema.RECORD_SCHEMAS,family)){issues.push(issue('UNKNOWN_COLLECTION',path,`Unknown canonical collection ${family}.`));continue;}
    for(const [index,row]of safe(rows).entries()){
      check(row,{...Object.fromEntries(schema.RESPONSE_RECORD_IDENTITY_CONTRACT.allowedKeys.map(key=>[key,string])),fields:{valueType:'OBJECT',nullable:false},relationships:{valueType:'OBJECT',nullable:false},evidenceRefs:{valueType:'STRING_ARRAY',nullable:false}},path+'/'+index);
      if(!object(row))continue;
      if(!validResponseIdentity(row,schema.RESPONSE_RECORD_IDENTITY_CONTRACT))issues.push(issue('INVALID_RECORD_IDENTITY',path+'/'+index,'Provide exactly one present tempKey or targetId member containing a nonempty STRING with its exact published identity.'));
      if(object(row.fields)&&Object.hasOwn(schema.RECORD_SCHEMAS,family))check(row.fields,Object.fromEntries(Object.keys(row.fields).filter(name=>Object.hasOwn(schema.RECORD_SCHEMAS[family].fieldDefinitions,name)).map(name=>[name,schema.recordResponseFieldDefinition(family,name)])),path+'/'+index+'/fields');
      if(object(row.relationships))for(const [name,value]of Object.entries(row.relationships))reference(value,path+'/'+index+'/relationships/'+pointerEscape(name));
    }
  }
  return issues;
}
// Only an already-invalid response may stop diagnostic enumeration. The private
// token cannot be supplied by response JSON; ordinary exceptions still escape.
function validateEnvelope(project,envelope,options={}){
  const contract=schema.RESPONSE_DIAGNOSTIC_CONTRACT,issues=[],stop=Object.freeze({}),append=Array.prototype.push;let errors=0;
  Object.defineProperty(issues,'push',{value(...items){for(const item of items){if(item.severity==='ERROR'&&errors>=contract.maxDetailedErrors){append.call(issues,issue(contract.limitCode,'/',contract.recovery));throw stop;}append.call(issues,item);if(item.severity==='ERROR')errors++;}return issues.length;}});
  try{return validateEnvelopeWithDiagnostics(project,envelope,options,issues);}
  catch(error){if(error!==stop)throw error;return {valid:false,issues:Array.from(issues),errorCount:issues.filter(item=>item.severity==='ERROR').length,warningCount:issues.filter(item=>item.severity==='WARNING').length,checkedAt:now(),responseSchema:typeof envelope?.schema==='string'?envelope.schema:null,responseType:typeof envelope?.responseType==='string'?envelope.responseType:null,canonicalEnvelopeSha256:hash.canonicalEnvelopeSha256(envelope)};}
}
function validateEnvelopeWithDiagnostics(project,envelope,{stage,promptRecord,rawSha256,rawResponseId=null,files=[]}={},issues=[]){
  const canonical=canonicalEnvelopeState(envelope);if(!canonical.valid)return {valid:false,issues:[canonical.issue],errorCount:1,warningCount:0,checkedAt:now(),responseSchema:null,responseType:null,canonicalEnvelopeSha256:null};
  workflow.ensureShape(project);
  if(rawResponseId&&!responseMediaClaimsAgree(findRaw(project,rawResponseId)))issues.push(issue('RESPONSE_MEDIA_TYPE_MISMATCH','/transport/mediaType','The selected response file reports a conflicting media type. Return the UTF-8 response.json file as application/json. The original bytes are preserved.'));
  for(const detail of responseIdentityTypeIssues(envelope))issues.push(detail);const resourceLimits=schema.responseResourceLimitsForPrompt(promptRecord);
  if(!issues.length)issues.push(...responsePhysicalShapeIssues(envelope,resourceLimits));
  if(!issues.length)responseNestedTypeIssues(envelope,Number(stage),promptRecord,issues);
  if(issues.length)return {valid:false,issues:Array.from(issues),errorCount:issues.length,warningCount:0,checkedAt:now(),responseSchema:typeof envelope.schema==='string'?envelope.schema:null,responseType:typeof envelope.responseType==='string'?envelope.responseType:null,canonicalEnvelopeSha256:canonical.sha256};
  if(schema.deferredExecutionFamily(Number(stage),envelope.operation)){
    try{const item=workflow.currentDeferredExecution(project,Number(stage),envelope.operation);if(item.native)throw new Error('Use the application-owned native execution control.');if(hash.stableStringify(item.binding)!==hash.stableStringify(promptRecord?.contextManifest?.deferredExecutionBinding))throw new Error('The deferred fixture or its current target changed; regenerate the operation.');}
    catch(error){issues.push(issue('STALE_DEFERRED_EXECUTION','/operation',error.message));}
  }
  if((promptRecord?.historyActivationId||null)!==(project.historyActivationId||null)&&!restoredCandidateBinding(project,{rawResponseId,rawSha256,promptRecord}))issues.push(issue('STALE_PROJECT_VERSION','/promptIdentity','This instruction belongs to an earlier activation. Export the current stage files before executing this operation.'));
  const stageNumber=Number(stage);
  const contract=schema.STAGE_CONTRACTS[stageNumber];
  if(!contract)issues.push(issue('INVALID_STAGE','/stage',`Stage ${stage} is outside the 30-stage workflow.`));
  unknownKeys(envelope,TOP_LEVEL_KEYS,'',issues);
  if(envelope.schema!==schema.RESPONSE_SCHEMA)issues.push(issue('WRONG_SCHEMA','/schema',`Expected ${schema.RESPONSE_SCHEMA}.`));
  for(const [key,definition] of Object.entries(schema.RESPONSE_ECHO_CONTRACT.envelopeFields))validateValue(definition,envelope[key],`/${key}`,issues,{required:true});
  if(envelope.contractProfileId!==schema.CONTRACT_PROFILE_ID)issues.push(issue('WRONG_CONTRACT_PROFILE','/contractProfileId',`Expected ${schema.CONTRACT_PROFILE_ID}.`));
  if(String(envelope.jobId||'')!==String(project.job.JOB_ID||''))issues.push(issue('WRONG_JOB_ID','/jobId',`Response JOB_ID ${envelope.jobId||'MISSING'} does not match ${project.job.JOB_ID}.`));
  if(Number(envelope.stage)!==stageNumber)issues.push(issue('WRONG_STAGE','/stage',`Response stage ${envelope.stage??'MISSING'} does not match Stage ${stageNumber}.`));
  const expectedOperation=promptRecord?.operation||contract?.operations?.[0];const operationContract=schema.operationContract(stageNumber,expectedOperation);if(String(envelope.operation||'')!==String(expectedOperation||''))issues.push(issue('WRONG_OPERATION','/operation',`Expected operation ${expectedOperation||'UNKNOWN'}.`));const expectedPromptEngineVersion=currentPromptEngineVersion(stageNumber,expectedOperation);if(!expectedPromptEngineVersion||promptRecord?.promptEngineVersion!==expectedPromptEngineVersion)issues.push(issue('STALE_PROMPT_ENGINE_VERSION','/promptIdentity',`The controlling instruction was generated by ${promptRecord?.promptEngineVersion||'an unversioned prompt engine'}; regenerate it with ${expectedPromptEngineVersion||'the current prompt engine'}.`));
  if(!object(envelope.scope))issues.push(issue('INVALID_SCOPE','/scope','scope must be an object.'));else{
    const expected=currentScope(project,promptRecord),scopeContract=schema.STAGE_OPERATION_SCOPE_MATRIX[`${stageNumber}:${expectedOperation}`],allowed=['projectRevision',...(scopeContract?.requiredDimensions||[])],placeholder=value=>typeof value!=='string'||['','UNKNOWN','NONE','NOT APPLICABLE','UNASSIGNED','PENDING'].includes(value.trim().toUpperCase());
    unknownKeys(envelope.scope,allowed,'/scope',issues);
    for(const key of scopeContract?.requiredDimensions||[]){if(placeholder(envelope.scope[key]))issues.push(issue('MISSING_REQUIRED_SCOPE',`/scope/${key}`,`Required operation scope ${key} is missing or unresolved.`));if(placeholder(expected[key]))issues.push(issue('INVALID_CONTROLLING_PROMPT_SCOPE',`/scope/${key}`,`The saved controlling prompt is missing required operation scope ${key}.`));}
    for(const key of RESPONSE_SCOPE_KEYS)if(JSON.stringify(envelope.scope[key]??null)!==JSON.stringify(expected[key]??null))issues.push(issue('STALE_SCOPE',`/scope/${key}`,`Scope ${key} does not match the controlling prompt.`));
    try{workflow.assertOperationScope(project,stageNumber,expectedOperation,expected);}catch(error){issues.push(issue(error.code||'INVALID_OPERATION_SCOPE',`/scope/${error.dimension||''}`,error.message));}
  }
  if(!schema.RESPONSE_TYPES.includes(envelope.responseType))issues.push(issue('INVALID_RESPONSE_TYPE','/responseType',`Response type must be one of ${schema.RESPONSE_TYPES.join(', ')}.`));
  else if(stageNumber===27&&expectedOperation==='ADVISORY_REVIEW'&&!safe(operationContract?.responseTypes).includes(envelope.responseType))issues.push(issue('INVALID_RESPONSE_TYPE','/responseType',`Response type ${envelope.responseType} is not permitted for Stage 27 ADVISORY_REVIEW; it is optional and non-gating and accepts only DATA_PROPOSAL. Record concerns in releaseGateReviews.`));
  const materialityBinding=promptRecord?.contextManifest?.comparisonMaterialityBinding;
  if([13,17,19].includes(stageNumber)&&expectedOperation==='COMPARE'){
    if(materialityBinding){
      if(!workflow.comparisonMaterialityBindingCurrent(project,materialityBinding))issues.push(issue('STALE_COMPARISON_MATERIALITY_TARGET','/records','The exact comparison, frozen contracts or author provenance changed. Export a fresh bound review.'));
      const independence=workflow.semanticReviewIndependence(project,materialityBinding,promptRecord.operationReservationId,rawResponseId||'');
      if(independence.determination!=='APPLICATION_ESTABLISHED')issues.push(issue('COMPARISON_MATERIALITY_INDEPENDENCE','/records',independence.reasons.join(' ')));
      if(envelope.responseType==='DATA_PROPOSAL'){
        const mode=schema.COMPARISON_MATERIALITY_CONTRACT.modes[materialityBinding.mode]||schema.COMPARISON_MATERIALITY_CONTRACT.modes.MATERIALITY_REVIEW;
        if(Object.keys(envelope.stageData||{}).length||Object.entries(envelope.records||{}).some(([family,rows])=>safe(rows).length&&!mode.collections.includes(family))||mode.collections.some(family=>safe(envelope.records?.[family]).length!==1))issues.push(issue('COMPARISON_MATERIALITY_RECORD_SET','/records','This bound mode requires exactly one semanticReviews and one materialityReviews record, no stageData and no other canonical records.'));
        for(const [family,fields] of Object.entries(mode.requiredFields))for(const [index,row] of safe(envelope.records?.[family]).entries())for(const field of fields)if(typeof row.fields?.[field]!=='string'||!row.fields[field].trim())issues.push(issue('COMPARISON_MATERIALITY_REQUIRED_FIELD',`/records/${family}/${index}/fields/${field}`,'The bound materiality review requires a nonempty string.'));
      }
    }else if(workflow.comparisonMaterialityPlan(project,stageNumber,promptRecord.scope)?.mode==='MATERIALITY_RECONCILE')issues.push(issue('COMPARISON_RECONCILIATION_REQUIRED','/records','The accepted material disagreement requires the application-bound independent reconciliation execution. The author cannot replace it.'));else if(safe(envelope.records?.materialityReviews).length||stageNumber!==19&&safe(envelope.records?.semanticReviews).length)issues.push(issue('COMPARISON_MATERIALITY_MODE_REQUIRED','/records','An author cannot submit its own materiality determination. Use the application-reserved independent review mode after the comparison is accepted.'));
  }
  const correctionTarget=promptRecord?.contextManifest?.deferredDefinitionCorrectionTarget;
  if(correctionTarget){
    const targetState=workflow.deferredDefinitionCorrectionTargetState(project,correctionTarget,{stage:stageNumber,operation:expectedOperation});
    for(const reason of targetState.reasons)issues.push(issue('INVALID_DEFERRED_DEFINITION_CORRECTION_TARGET','/records',reason));
    if(envelope.responseType==='DATA_PROPOSAL'){
      const rows=safe(envelope.records?.[correctionTarget.family]),others=Object.entries(envelope.records||{}).some(([family,list])=>family!==correctionTarget.family&&safe(list).length);
      if(rows.length!==1||others)issues.push(issue('INVALID_DEFERRED_DEFINITION_CORRECTION_SHAPE','/records','This application-bound correction must propose exactly one new definition in the supplied family and no unrelated canonical records. Use a fresh response-local tempKey; ordinary additive author operations have no such replacement binding.'));
      else if(targetState.valid){const fields=['REQ_ID',correctionTarget.family==='regressions'?'DEFECT_ID':'VALIDATOR_DEFECT_ID'];for(const name of fields){const prior=workflow.recordValue(targetState.subject,name)||targetState.subject.relationships?.[name];if(typeof prior==='string'&&!['','UNKNOWN','NONE','NOT APPLICABLE'].includes(prior)&&rows[0]?.relationships?.[name]?.recordId!==prior)issues.push(issue('INCOMPATIBLE_DEFINITION_CORRECTION_OBLIGATION',`/records/${correctionTarget.family}/0/relationships/${name}`,'The bound correction must retain this definition’s exact governing '+name+'; it cannot retire or replace another obligation.'));}}
    }
  }


  if(!object(envelope.promptIdentity))issues.push(issue('MISSING_PROMPT_IDENTITY','/promptIdentity','promptIdentity must be an object.'));
  else{
    unknownKeys(envelope.promptIdentity,['instructionId','bodySha256','contractSha256','contextSignature'],'/promptIdentity',issues);
    for(const [key,definition] of Object.entries(schema.RESPONSE_ECHO_CONTRACT.promptIdentityFields))validateValue(definition,envelope.promptIdentity[key],`/promptIdentity/${key}`,issues,{required:true});
    const expectedId=promptRecord?.instructionId||promptRecord?.promptId;
    const expectedHash=promptRecord?.bodySha256||promptRecord?.sha256;
    const expectedContractHash=promptRecord?.contractSha256;const expectedContextSignature=promptRecord?.contextSignature;
    if(!expectedId||!expectedHash||!expectedContractHash||!expectedContextSignature)issues.push(issue('PROMPT_NOT_SAVED','/promptIdentity','The controlling generated instruction is unavailable or has no canonical identity.'));
    if(String(envelope.promptIdentity.instructionId||'')!==String(expectedId||''))issues.push(issue('STALE_PROMPT_IDENTITY','/promptIdentity/instructionId',`Expected instruction ${expectedId||'UNKNOWN'}.`));
    if(String(envelope.promptIdentity.bodySha256||'')!==String(expectedHash||''))issues.push(issue('STALE_PROMPT_HASH','/promptIdentity/bodySha256',`Expected body SHA-256 ${expectedHash||'UNKNOWN'}.`));
    if(String(envelope.promptIdentity.contractSha256||'')!==String(expectedContractHash||''))issues.push(issue('STALE_CONTRACT_HASH','/promptIdentity/contractSha256',`Expected contract SHA-256 ${expectedContractHash||'UNKNOWN'}.`));
    if(String(envelope.promptIdentity.contextSignature||'')!==String(expectedContextSignature||''))issues.push(issue('STALE_CONTEXT_SIGNATURE','/promptIdentity/contextSignature',`Expected context signature ${expectedContextSignature||'UNKNOWN'}.`));
    const latest=safe(project.projectData.generatedPrompts).filter(record=>!record.invalidatedBy&&samePromptTarget(record,promptRecord)).at(-1);
    if(latest&&String(latest.instructionId||latest.promptId)!==String(expectedId||''))issues.push(issue('STALE_PROMPT_IDENTITY','/promptIdentity/instructionId','A newer generated instruction exists for this exact operation and scope.'));
  }

  const transportBound=Boolean(promptRecord?.transportBindingRequired||promptRecord?.operationReservationId||promptRecord?.packageId||promptRecord?.challengeNonce);
  if(transportBound){
    const expectedPackageId=String(promptRecord?.packageId||''),expectedReservationId=String(promptRecord?.operationReservationId||''),expectedNonce=String(promptRecord?.challengeNonce||'');
    for(const [key,definition] of Object.entries(schema.RESPONSE_ECHO_CONTRACT.reservationIdentityFields))validateValue(definition,envelope[key],`/${key}`,issues,{required:true});
    if(!String(envelope.packageId||'').trim())issues.push(issue('MISSING_PACKAGE_ID','/packageId','A reservation-bound external response must echo the application-provided packageId.'));else if(String(envelope.packageId)!==expectedPackageId)issues.push(issue('PACKAGE_ID_MISMATCH','/packageId',`Expected packageId ${expectedPackageId||'MISSING_FROM_PROMPT'}.`));
    if(!String(envelope.operationReservationId||'').trim())issues.push(issue('MISSING_OPERATION_RESERVATION_ID','/operationReservationId','A reservation-bound external response must echo the application-provided operationReservationId.'));else if(String(envelope.operationReservationId)!==expectedReservationId)issues.push(issue('OPERATION_RESERVATION_MISMATCH','/operationReservationId',`Expected operationReservationId ${expectedReservationId||'MISSING_FROM_PROMPT'}.`));
    if(!String(envelope.challengeNonce||'').trim())issues.push(issue('MISSING_CHALLENGE_NONCE','/challengeNonce','A reservation-bound external response must echo the application-provided challengeNonce.'));else if(String(envelope.challengeNonce)!==expectedNonce)issues.push(issue('CHALLENGE_NONCE_MISMATCH','/challengeNonce','challengeNonce does not match the controlling operation reservation.'));
    const reservation=operationReservationForPrompt(project,promptRecord);
    if(!reservation)issues.push(issue('STALE_OPERATION_RESERVATION','/operationReservationId','The controlling prompt no longer has a current application-owned operation reservation.'));
    else{
      const status=upper(workflow.recordValue(reservation,'STATUS')),preserving=['RESERVED','EXPORTED','ORPHANED','RESUMED','RESPONSE_STAGED'];
      const restored=restoredCandidateBinding(project,{rawResponseId,rawSha256,promptRecord}),effectiveRevision=restored?.sourceRevision??Number(project.revision||0),reservationRevision=Number(workflow.recordValue(reservation,'RESERVATION_REVISION'));
      if(!Number.isSafeInteger(reservationRevision)||reservationRevision!==effectiveRevision&&!(!restored&&workflow.reservationRevisionKeptByActivation(project,reservation))||reservationRevision!==Number(workflow.recordValue(reservation,'EXPECTED_REVISION'))||reservationRevision!==Number(promptRecord?.scope?.projectRevision))issues.push(issue('STALE_RESERVATION_REVISION','/scope/projectRevision','The operation reservation no longer belongs to the current project revision.'));
      if(!preserving.includes(status))issues.push(issue('STALE_OPERATION_RESERVATION','/operationReservationId',`Operation reservation is ${status||'UNKNOWN'} and no longer accepts a response.`));
      if(String(workflow.recordValue(reservation,'PACKAGE_ID')||'')!==expectedPackageId)issues.push(issue('RESERVATION_PACKAGE_MISMATCH','/packageId','The saved prompt packageId no longer matches the operation reservation.'));
      if(String(workflow.recordValue(reservation,'PROMPT_ID')||'')!==String(promptRecord?.instructionId||promptRecord?.promptId||''))issues.push(issue('RESERVATION_PROMPT_MISMATCH','/promptIdentity/instructionId','The operation reservation is bound to a different prompt identity.'));
      if(String(workflow.recordValue(reservation,'CHALLENGE_NONCE')||'')!==expectedNonce)issues.push(issue('RESERVATION_NONCE_MISMATCH','/challengeNonce','The saved prompt challenge nonce no longer matches the operation reservation.'));
      if(hash.sha256Value(workflow.recordValue(reservation,'SCOPE')||{})!==hash.sha256Value(promptRecord?.scope||{}))issues.push(issue('RESERVATION_SCOPE_MISMATCH','/scope','The saved prompt scope no longer matches the operation reservation.'));
    }
    if(rawResponseId){const raw=safe(project?.projectData?.rawResponses).find(record=>record?.rawResponseId===rawResponseId),transport=raw?.transport||{};for(const [key,expected,code,path] of [['packageId',expectedPackageId,'RESPONSE_STAGING_PACKAGE_MISMATCH','/packageId'],['operationReservationId',expectedReservationId,'RESPONSE_STAGING_RESERVATION_MISMATCH','/operationReservationId'],['challengeNonce',expectedNonce,'RESPONSE_STAGING_NONCE_MISMATCH','/challengeNonce']])if(String(transport?.[key]||'')!==String(expected||''))issues.push(issue(code,path,`Staged response transport ${key} does not match the controlling prompt.`));if(transport?.promptIdentity&&hash.sha256Value(transport.promptIdentity)!==hash.sha256Value({instructionId:promptRecord.instructionId||promptRecord.promptId,bodySha256:promptRecord.bodySha256||promptRecord.sha256,contractSha256:promptRecord.contractSha256,contextSignature:promptRecord.contextSignature}))issues.push(issue('RESPONSE_STAGING_PROMPT_MISMATCH','/promptIdentity','Staged response transport promptIdentity does not match the controlling prompt.'));}
  }

  if(!object(envelope.stageData))issues.push(issue('INVALID_STAGE_DATA','/stageData','stageData must be an object.'));
  if(!object(envelope.records))issues.push(issue('INVALID_RECORDS','/records','records must be an object.'));
  for(const key of ['humanInputRequests','humanAuthorityCandidates','evidence','unresolved','warnings','attachments']){if(key==='humanAuthorityCandidates'&&envelope[key]===undefined)continue;if(!Array.isArray(envelope[key]))issues.push(issue('INVALID_ARRAY',`/${key}`,`${key} must be an array.`));}

  const seenTemporaryKeys=new Map();
  const registerTemp=(key,path,type)=>{
    if(key===undefined||key===''){issues.push(issue('MISSING_TEMPORARY_KEY',path,'A response-local temporary key is required.'));return '';}
    if(typeof key!=='string'){issues.push(issue('WRONG_VALUE_TYPE',path,'Temporary keys must be STRING values; no coercion or trimming is performed.'));return '';}
    const value=key,rule=schema.RESPONSE_TEMPORARY_KEY_CONTRACT;
    if(!new RegExp(rule.pattern).test(value))issues.push(issue('INVALID_TEMPORARY_KEY',path,`Temporary keys must be at most ${rule.maxLength} characters, begin with an ASCII letter, and contain only ASCII letters, digits, dot, underscore, colon, or hyphen. Keys are preserved exactly without trimming.`));
    if(seenTemporaryKeys.has(value))issues.push(issue('DUPLICATE_TEMPORARY_KEY',path,`Temporary key ${value} is already used at ${seenTemporaryKeys.get(value)}.`));
    else seenTemporaryKeys.set(value,`${type}:${path}`);
    return value;
  };

  const allowedStageData=new Set(operationContract?.allowedStageData||contract?.allowedStageData||[]);
  if(object(envelope.stageData)){
    for(const [name,value] of Object.entries(envelope.stageData)){
      const path=`/stageData/${pointerEscape(name)}`;
      const definition=schema.STAGE_FIELDS[stageNumber]?.[name];
      if(!definition){issues.push(issue('UNKNOWN_STAGE_FIELD',path,`Stage ${stageNumber} has no field ${name}.`));continue;}
      validateValue(definition,value,path,issues,{maxTextFieldLength:schema.responseStageFieldTextLimit(stageNumber,expectedOperation,name,resourceLimits)});
      if(!schema.authorizeMutation({fieldDefinition:definition,actor:'AGENT',mutationType:'RESPONSE_INGESTION'}).authorized)issues.push(issue('FIELD_OWNERSHIP_VIOLATION',path,`${name} is owned by ${definition.producer}, not the external agent.`));
      else if(!allowedStageData.has(name))issues.push(issue('STAGE_OPERATION_FIELD_VIOLATION',path,`${name} is not writable by operation ${expectedOperation}.`));
      if(value===undefined)issues.push(issue('UNDEFINED_VALUE',path,'Undefined values cannot be ingested.'));
    }
  }

  const allowedCollections=new Set(operationContract?.agentWritableCollections||contract?.agentWritableCollections||contract?.allowedCollections||[]);
  for(const [collection,list] of Object.entries(envelope.records||{}))if(Array.isArray(list)&&list.length>resourceLimits.maxRecordsPerCollection)issues.push(issue('RESOURCE_LIMIT_EXCEEDED',`/records/${pointerEscape(collection)}`,'Too many records in collection.'));
  if(safe(envelope.evidence).length>resourceLimits.maxEvidenceRecords)issues.push(issue('RESOURCE_LIMIT_EXCEEDED','/evidence','Too many evidence records.'));if(safe(envelope.attachments).length>(contract?.resourceLimits?.maxAttachments||25))issues.push(issue('RESOURCE_LIMIT_EXCEEDED','/attachments','Too many attachments.'));
  const responseRecordIndex=new Map();
  if(object(envelope.records)){
    for(const [collection,list] of Object.entries(envelope.records)){
      const collectionPath=`/records/${pointerEscape(collection)}`;
      const definition=schema.RECORD_SCHEMAS[collection];
      if(!definition){issues.push(issue('UNKNOWN_COLLECTION',collectionPath,`Unknown canonical collection ${collection}.`));continue;}
      if(!allowedCollections.has(collection))issues.push(issue('STAGE_SCOPE_VIOLATION',collectionPath,`${collection} is not writable from Stage ${stageNumber}.`));
      if(!Array.isArray(list)){issues.push(issue('INVALID_COLLECTION_VALUE',collectionPath,`${collection} must be an array.`));continue;}
      list.forEach((record,index)=>{
        const path=`${collectionPath}/${index}`;
        if(!object(record)){issues.push(issue('INVALID_RECORD',path,'Each record proposal must be an object.'));return;}
        unknownKeys(record,RECORD_KEYS,path,issues);
        if(!validResponseIdentity(record,schema.RESPONSE_RECORD_IDENTITY_CONTRACT))issues.push(issue('INVALID_RECORD_IDENTITY',path,'Provide exactly one present tempKey or targetId member containing a nonempty STRING; preserve its exact value without coercion or normalization.'));
        const identityMode=definition.commitPolicy===schema.COLLECTION_POLICIES.UPDATE_RESERVED?'TARGET_ID_ONLY':'TEMP_KEY_ONLY';
        if(identityMode==='TARGET_ID_ONLY'&&!record.targetId)issues.push(issue('INVALID_RECORD_IDENTITY',path,`${collection} is application-reserved and must use targetId.`));
        if(identityMode==='TARGET_ID_ONLY'&&record.tempKey)issues.push(issue('INVALID_RECORD_IDENTITY',`${path}/tempKey`,`${collection} cannot create a new record from this operation.`));
        if(identityMode==='TEMP_KEY_ONLY'&&!record.tempKey)issues.push(issue('INVALID_RECORD_IDENTITY',path,`${collection} must be proposed with a response-local tempKey.`));
        if(identityMode==='TEMP_KEY_ONLY'&&record.targetId)issues.push(issue('INVALID_RECORD_IDENTITY',`${path}/targetId`,`${collection} does not permit agent updates of existing canonical records.`));
        let tempKey='';if(record.tempKey){tempKey=registerTemp(record.tempKey,`${path}/tempKey`,collection);if(tempKey)responseRecordIndex.set(tempKey,{collection,record,path});}
        if(record.targetId){const target=workflow.records(project,collection,{active:true}).find(existing=>workflow.recordId(existing,collection)===String(record.targetId));if(!target)issues.push(issue('INVALID_RESERVED_TARGET',`${path}/targetId`,`Target ${record.targetId} does not exist as an active ${collection} record.`));else{const lifecycle=upper(target.status||workflow.recordValue(target,'STATUS')||'RESERVED');if(!['RESERVED','PENDING_AGENT','OPEN'].includes(lifecycle))issues.push(issue('INVALID_RESERVED_TARGET',`${path}/targetId`,'Target record is not in an agent-completable reserved state.'));const expected=currentScope(project,promptRecord),targetScope=target.scope||{};for(const key of ['iterationId','candidateId','baselineId','productId'])if(expected[key]!=null&&targetScope[key]!=null&&String(expected[key])!==String(targetScope[key]))issues.push(issue('TARGET_SCOPE_MISMATCH',`${path}/targetId`,`Target ${record.targetId} belongs to a different ${key}.`));if(collection==='runs'&&expected.runId&&String(record.targetId)!==String(expected.runId))issues.push(issue('TARGET_SCOPE_MISMATCH',`${path}/targetId`,`Target run ${record.targetId} does not match controlling run ${expected.runId}.`));if(collection==='runs'&&expected.contextId&&String(workflow.recordValue(target,'CONTEXT_ID')||'')!==String(expected.contextId))issues.push(issue('TARGET_SCOPE_MISMATCH',`${path}/targetId`,`Target run context does not match controlling context ${expected.contextId}.`));if(collection==='products'&&expected.productId&&String(record.targetId)!==String(expected.productId))issues.push(issue('TARGET_SCOPE_MISMATCH',`${path}/targetId`,`Target product ${record.targetId} does not match controlling product ${expected.productId}.`));}}
        if(!object(record.fields)){issues.push(issue('INVALID_RECORD_FIELDS',`${path}/fields`,'fields must be an object.'));return;}
        if(['tests','regressions'].includes(collection)||collection==='failureTests'&&Object.keys(record.fields||{}).some(key=>schema.TIMING_FIELDS.includes(key))){const timing=schema.validateVerificationTiming(record.fields||{},{...(['failureTests','regressions'].includes(collection)?{subjectFamily:collection}:{}),resolveReference:(family,id)=>workflow.recordsForCurrentScope(workflow.stageContext(project,stageNumber),family).some(row=>workflow.recordId(row,family)===id)||workflow.deferredDefinitionCorrectionInputState(project,promptRecord,family,id).allowed?id:null});for(const reason of timing.reasons)issues.push(issue('INVALID_TEST_TIMING',`${path}/fields`,reason));}
        if(['failureTests','regressions'].includes(collection)){
          const compatibilityPath=`${path}/fields/EXECUTION_COMPATIBILITY`,required=schema.deferredDefinitionCompatibilityRequired(record,collection),present=Object.hasOwn(record.fields,'EXECUTION_COMPATIBILITY');
          if(required&&!present)issues.push(issue('MISSING_DEFERRED_DEFINITION_COMPATIBILITY',compatibilityPath,'This deferred definition requires EXECUTION_COMPATIBILITY and its complete bound support. Return the published family object and current supporting evidence; ordinary immediate legacy definitions without a deferred test are exempt.'));
          if(present){const checked=schema.validateDeferredDefinitionCompatibility(record.fields.EXECUTION_COMPATIBILITY,collection,{maxTextFieldLength:contract?.resourceLimits?.maxTextFieldLength??schema.DEFAULT_RESOURCE_LIMITS.maxTextFieldLength,onIssue:detail=>issues.push(issue(detail.code,compatibilityPath+(detail.path==='/'?'':detail.path),detail.message))});if(required&&checked.valid)for(const key of schema.DEFERRED_DEFINITION_COMPATIBILITY_CONTRACT.determinationProperties)if(record.fields.EXECUTION_COMPATIBILITY[key]!=='TRUE')issues.push(issue('UNPROVEN_DEFERRED_DEFINITION_COMPATIBILITY',compatibilityPath+'/'+key,'Deferred canonical admission requires supported TRUE for '+key+'; FALSE or UNKNOWN remains unproven. Preserve the fixture/work and return a truthful blocker or corrected supported definition.'));}
        }
        if(collection==='expectedVarianceContracts'||collection==='tests'&&Object.hasOwn(record.fields,'EXPECTED_VARIANCE_CONTRACT')){
          const direct=collection==='expectedVarianceContracts',checked=schema.normalizeExpectedVarianceContract(direct?record.fields:record.fields.EXPECTED_VARIANCE_CONTRACT,{form:direct?'CANONICAL_FIELDS':'EMBEDDED'});
          for(const message of checked.issues)issues.push(issue('INVALID_EXPECTED_VARIANCE_CONTRACT',direct?`${path}/fields`:`${path}/fields/EXPECTED_VARIANCE_CONTRACT`,message));
          if(direct&&!Object.hasOwn(record.relationships||{},'TEST_ID'))issues.push(issue('MISSING_EXPECTED_VARIANCE_TEST',`${path}/relationships/TEST_ID`,'Return the published typed TEST_ID reference to the exact current or same-response test governed by this contract.'));
        }
        if(record.relationships!==undefined&&!object(record.relationships))issues.push(issue('INVALID_RELATIONSHIPS',`${path}/relationships`,'relationships must be an object.'));
        if(record.evidenceRefs!==undefined)validateValue({valueType:'STRING_ARRAY',nullable:false},record.evidenceRefs,`${path}/evidenceRefs`,issues);
        if(record.evidenceRefs!==undefined&&!Array.isArray(record.evidenceRefs))issues.push(issue('INVALID_EVIDENCE_REFS',`${path}/evidenceRefs`,'evidenceRefs must be an array.'));
        const allowedFields=new Set(schema.recordAgentFields(collection));
        for(const [name,value] of Object.entries(record.fields)){
          const fieldPath=`${path}/fields/${pointerEscape(name)}`;
          const fieldDefinition=schema.recordResponseFieldDefinition(collection,name);
          if(!fieldDefinition){issues.push(issue('UNKNOWN_RECORD_FIELD',fieldPath,`${collection} has no field ${name}.`));continue;}
          validateValue(fieldDefinition,value,fieldPath,issues,{recordCollection:collection,recordField:name,required:collection!=='sourceSearchContracts'&&schema.recordResponseRequiredFields(collection).includes(name),maxTextFieldLength:contract?.resourceLimits?.maxTextFieldLength??schema.DEFAULT_RESOURCE_LIMITS.maxTextFieldLength});
          if(!allowedFields.has(name)||!schema.authorizeMutation({fieldDefinition:fieldDefinition,actor:'AGENT',mutationType:'RESPONSE_INGESTION'}).authorized)issues.push(issue('FIELD_OWNERSHIP_VIOLATION',fieldPath,`${name} is owned by ${fieldDefinition.producer}; the agent cannot set it.`));
          if(value===undefined)issues.push(issue('UNDEFINED_VALUE',fieldPath,'Undefined values cannot be ingested.'));
        }
        for(const required of collection==='sourceSearchContracts'?[]:schema.recordResponseRequiredFields(collection)){
          const def=definition.fieldDefinitions[required];
          if(def?.producer!==schema.PRODUCER.AGENT)continue;
          const value=record.fields[required];
          if(value===undefined||value===null||requiredStringEmpty(value,collection,required)||(Array.isArray(value)&&!value.length))issues.push(issue('MISSING_REQUIRED_FIELD',`${path}/fields/${pointerEscape(required)}`,`${required} is required.`));
        }
        if(object(record.relationships)){
          for(const [name,reference] of Object.entries(record.relationships)){
            const relationPath=`${path}/relationships/${pointerEscape(name)}`;
            const expectedCollection=definition.relationships[name];
            if(!expectedCollection){issues.push(issue('UNKNOWN_RELATIONSHIP',relationPath,`${name} is not a relationship field for ${collection}.`));continue;}
            if(!object(reference)){issues.push(issue('INVALID_RELATIONSHIP_REFERENCE',relationPath,'Relationship reference must be an object.'));continue;}
            unknownKeys(reference,schema.RESPONSE_RELATIONSHIP_REFERENCE_KEYS,relationPath,issues);
            if(!validResponseIdentity(reference))issues.push(issue('INVALID_RELATIONSHIP_REFERENCE',relationPath,'Provide exactly one present tempKey or recordId member containing a nonempty STRING; preserve its exact value without coercion or normalization. Temporary keys must follow the published temporary-key contract.'));
          }
        }
        if(collection==='representationInspections'){
          const parsed=workflow.parseRepresentationInspectionObservation({fields:record.fields});
          if(parsed.parseError)issues.push(issue('INVALID_REPRESENTATION_OBSERVATIONS',`${path}/fields/OBSERVATIONS`,parsed.reasons[0]));
          for(const detail of parsed.shapeIssues||[])issues.push(issue('WRONG_VALUE_TYPE',`${path}/fields/OBSERVATIONS${detail.path}`,detail.message));
        }
        if(collection==='sources')for(const message of schema.sourceClassificationIssues(record.fields))issues.push(issue('INVALID_EXTERNAL_SOURCE',path,message));
        if(collection==='sourceSearchContracts')for(const problem of schema.sourceSearchContractIssues(record.fields)){const fieldPath=`${path}/fields/${pointerEscape(problem.field)}`;if(!issues.some(existing=>existing.code===problem.code&&existing.path===fieldPath))issues.push(issue(problem.code,fieldPath,problem.message));}
        if(collection==='tests'&&String(record.fields.EXECUTION_MODE||'').toUpperCase()==='APPLICATION_DETERMINISTIC'){const runtimeCheck=testRuntime.validateSpec(record.fields.EXECUTABLE_SPEC,record.fields.EXECUTABLE_INPUT_BINDINGS);for(const message of runtimeCheck.issues)issues.push(issue('INVALID_TEST_IR',`${path}/fields/EXECUTABLE_SPEC`,message));if(String(record.fields.REQUIRED_CAPABILITY||'')!==testRuntime.CAPABILITY)issues.push(issue('INVALID_TEST_IR_CAPABILITY',`${path}/fields/REQUIRED_CAPABILITY`,`Application deterministic tests require ${testRuntime.CAPABILITY}.`));if(String(record.fields.EXECUTABLE_KIND||'').toUpperCase()!=='TEST_IR')issues.push(issue('INVALID_TEST_IR_KIND',`${path}/fields/EXECUTABLE_KIND`,'Application deterministic tests require EXECUTABLE_KIND TEST_IR.'));for(const [bindingName,binding] of Object.entries(record.fields.EXECUTABLE_INPUT_BINDINGS||{})){const artifactId=typeof binding==='string'?binding:binding?.kind==='CANONICAL_VALUE'?'':String(binding?.artifactId||'');if(!artifactId)continue;const artifact=workflow.records(project,'artifacts',{active:true}).find(item=>workflow.recordId(item,'artifacts')===artifactId);if(!artifact)issues.push(issue('INVALID_TEST_IR_BINDING',`${path}/fields/EXECUTABLE_INPUT_BINDINGS/${pointerEscape(bindingName)}`,`Artifact binding ${artifactId} is not an active artifact in this project.`));}const routeIssue=workflow.nativeTestRouteIssue({fields:record.fields});if(routeIssue)issues.push(issue('UNSUPPORTED_NATIVE_TEST_ROUTE',`${path}/fields/EXECUTION_MODE`,routeIssue));}
      });
    }
  }

  if(stageNumber===6&&schema.SEMANTIC_STAGE_OPERATIONS[6]?.authorOperations.includes(envelope.operation)){try{workflow.stageSixNativeInputMembership(project,{tests:safe(envelope.records?.tests),promptRecord});}catch(error){issues.push(issue('INVALID_TEST_IR_BINDING','/records/tests',error.message));}}

  const suppliedFiles=safe(files),attachmentIndex=new Map();let attachmentSlots=[];
  try{attachmentSlots=attachmentSlotPlan(project,envelope,promptRecord);}catch(error){if(safe(envelope.attachments).length||error.code==='MISSING_REQUIRED_ATTACHMENT_DECLARATION')issues.push(issue(error.code||'INVALID_ATTACHMENT_SLOT_PLAN','/attachments',error.message));}
  const slotIds=new Set(attachmentSlots.map(slot=>slot.attachmentSlotId));
  const declaredSlots=new Set(safe(envelope.attachments).map(item=>item?.attachmentSlotId)),selectedArtifacts=new Set();
  for(const file of suppliedFiles){
    try{verifiedReturnedArtifactOptions(project,file,{stage:stageNumber,rawResponseId,scope:envelope.scope||{}});}catch(error){issues.push(issue(error.code||'ARTIFACT_ALLOCATION_REQUIRED','/attachments',error.message));}
    if(!file?.attachmentSlotId||!declaredSlots.has(file.attachmentSlotId))issues.push(issue('UNEXPECTED_RETURNED_FILE','/attachments','Every selected file must belong to one declared current returned slot. Extra or unassigned selected files are rejected.'));
    else if(!slotIds.has(file.attachmentSlotId))issues.push(issue('UNKNOWN_ATTACHMENT_SLOT','/attachments','Returned-file mapping belongs to an unknown or stale slot.'));
    const id=String(file?.artifactId||file?.id||'');if(id&&selectedArtifacts.has(id))issues.push(issue('DUPLICATE_RETURNED_ARTIFACT','/attachments','One selected artifact cannot fill multiple returned slots.'));if(id)selectedArtifacts.add(id);
  }
  try{hash.normalizeFilenameSet(safe(envelope.attachments).filter(item=>typeof item?.filename==='string').map(item=>item.filename));}catch(error){if(/COLLISION|DUPLICATE_CANONICAL_PATH/.test(String(error.message)))issues.push(issue('ATTACHMENT_FILENAME_COLLISION','/attachments',error.message));}
  let declaredFileBytes=0;
  if(Array.isArray(envelope.attachments))envelope.attachments.forEach((attachment,index)=>{
    const path=`/attachments/${index}`;
    if(!object(attachment)){issues.push(issue('INVALID_ATTACHMENT',path,'Attachment metadata must be an object.'));return;}
    unknownKeys(attachment,ATTACHMENT_KEYS,path,issues);validateNestedResponseFields(attachment,'attachments',path,issues);
    const tempKey=registerTemp(attachment.temporaryKey,`${path}/temporaryKey`,'attachment');
    const filename=typeof attachment.filename==='string'?attachment.filename:'',mediaType=String(attachment.mediaType||'').trim(),claimedSize=attachment.byteSize,claimedHash=String(attachment.sha256||'').toLowerCase();
    if(!filename)issues.push(issue('MISSING_ATTACHMENT_FILENAME',`${path}/filename`,'filename is required.'));
    try{if(typeof attachment.filename!=='string')throw new TypeError('filename must be a string.');hash.normalizeFilename(filename,{allowPath:true});}catch(error){issues.push(issue('INVALID_ATTACHMENT_FILENAME',`${path}/filename`,error.message));}
    if(!mediaType)issues.push(issue('MISSING_ATTACHMENT_MEDIA_TYPE',`${path}/mediaType`,'mediaType is required.'));
    else if(typeof attachment.mediaType!=='string'||! /^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+(?:\s*;[^\r\n]*)?$/.test(mediaType))issues.push(issue('INVALID_ATTACHMENT_MEDIA_TYPE',`${path}/mediaType`,'mediaType must be a syntactically valid MIME claim, not instructions or an arbitrary label.'));
    if(!Number.isSafeInteger(claimedSize)||claimedSize<0)issues.push(issue('INVALID_ATTACHMENT_BYTE_SIZE',`${path}/byteSize`,'byteSize must be a non-negative integer.'));
    if(!/^[0-9a-f]{64}$/.test(claimedHash))issues.push(issue('INVALID_ATTACHMENT_SHA256',`${path}/sha256`,'sha256 must be a 64-character hexadecimal SHA-256 digest.'));
    if(attachment.required!==undefined&&typeof attachment.required!=='boolean')issues.push(issue('WRONG_VALUE_TYPE',`${path}/required`,'required must be BOOLEAN when supplied.'));
    const slot=attachmentSlots.find(item=>item.temporaryKey===tempKey),mapped=slot?suppliedFiles.filter(file=>file?.attachmentSlotId===slot.attachmentSlotId):[];
    if(slot){
      if(Number.isSafeInteger(claimedSize)&&claimedSize>=0){declaredFileBytes+=claimedSize;if(claimedSize>slot.maximumSize)issues.push(issue('ATTACHMENT_SIZE_LIMIT',`${path}/byteSize`,'The file exceeds its preissued slot maximum.'));}
      const declaredType=mediaType.split(';')[0].trim().toLowerCase();if(!slot.allowedMediaTypes.some(type=>type==='*/*'||type.toLowerCase()===declaredType||type.endsWith('/*')&&declaredType.startsWith(type.slice(0,-1).toLowerCase())))issues.push(issue('ATTACHMENT_MEDIA_TYPE_NOT_ALLOWED',`${path}/mediaType`,'The MIME claim is outside the issued slot contract.'));
      if(slot.expectedDigest&&claimedHash!==slot.expectedDigest)issues.push(issue('ATTACHMENT_EXPECTED_DIGEST_MISMATCH',`${path}/sha256`,'The digest differs from the known digest in the issued slot.'));
      if(slot.filenameRule.kind==='EXACT_PATH'&&filename!==slot.filenameRule.canonicalPath)issues.push(issue('ATTACHMENT_FILENAME_CONTRACT_MISMATCH',`${path}/filename`,'The declared filename differs from the issued exact path.'));
    }
    if(mapped.length!==1){if(mapped.length>1||slot)issues.push(issue(mapped.length>1?'DUPLICATE_ATTACHMENT_SLOT':suppliedFiles.length?'ATTACHMENT_SLOT_REQUIRED':'MISSING_REQUIRED_ATTACHMENT',path,`Select exactly one returned file in the application slot for ${filename}. Filename or selection order alone cannot map a file.`));return;}
    const byName=mapped.filter(file=>String(file?.name??file?.filename??'')===filename);
    if(!byName.length){issues.push(issue('ATTACHMENT_FILENAME_MISMATCH',path,`The file selected in this slot must have filename ${filename}.`));return;}
    const byType=byName.filter(file=>mediaTypeClaimsAgree(mediaType,file?.type??file?.mediaType));if(!byType.length){issues.push(issue('ATTACHMENT_MEDIA_TYPE_MISMATCH',`${path}/mediaType`,`Supplied ${filename} media type does not match the declared value.`));return;}
    const bySize=byType.filter(file=>Number(file?.size??file?.byteSize)===claimedSize);if(!bySize.length){issues.push(issue('ATTACHMENT_BYTE_SIZE_MISMATCH',`${path}/byteSize`,`Supplied ${filename} byte size does not match the declared value.`));return;}
    const match=bySize.find(file=>String(file?.sha256||'').toLowerCase()===claimedHash);if(!match){issues.push(issue('ATTACHMENT_SHA256_MISMATCH',`${path}/sha256`,`Supplied ${filename} SHA-256 does not match the declared value.`));return;}
    const artifactId=String(match.artifactId||match.id||'');if(!artifactId){issues.push(issue('UNRESOLVED_EVIDENCE_ATTACHMENT',path,'Verified supplied attachment has no canonical artifact identity.'));return;}
    if(tempKey)attachmentIndex.set(tempKey,{artifactId,file:match,path});
  });

  if(!Number.isSafeInteger(declaredFileBytes)||declaredFileBytes>globalThis.closedLoopPromptEngine.RETURNED_FILE_LIMITS.maxTotalBytes)issues.push(issue('ATTACHMENT_TOTAL_SIZE_LIMIT','/attachments','The declared returned files exceed the application transport byte limit.'));

  const evidenceIndex=new Map();
  if(Array.isArray(envelope.evidence))envelope.evidence.forEach((evidence,index)=>{
    const path=`/evidence/${index}`;
    if(!object(evidence)){issues.push(issue('INVALID_EVIDENCE',path,'Evidence must be an object.'));return;}
    unknownKeys(evidence,EVIDENCE_KEYS,path,issues);
    const tempKey=registerTemp(evidence.temporaryKey,`${path}/temporaryKey`,'evidence');
    if(tempKey)evidenceIndex.set(tempKey,{evidence,path});
    for(const [name,mapping] of Object.entries(schema.RESPONSE_EVIDENCE_FIELD_MAP)){
      if(mapping.required&&(evidence[name]===undefined||typeof evidence[name]==='string'&&!evidence[name].trim()))issues.push(issue('MISSING_EVIDENCE_FIELD',`${path}/${name}`,`${name} is required.`));
      if(evidence[name]!==undefined)validateValue(schema.RECORD_SCHEMAS.evidenceRecords.fieldDefinitions[mapping.canonicalField],evidence[name],`${path}/${name}`,issues,{maxTextFieldLength:contract.resourceLimits.maxTextFieldLength});
    }
    if(evidence.sourceRef!==undefined){if(!object(evidence.sourceRef))issues.push(issue('INVALID_EVIDENCE_SOURCE_REF',`${path}/sourceRef`,'sourceRef must be a relationship object.'));else{unknownKeys(evidence.sourceRef,schema.RESPONSE_RELATIONSHIP_REFERENCE_KEYS,`${path}/sourceRef`,issues);if(!validResponseIdentity(evidence.sourceRef))issues.push(issue('INVALID_EVIDENCE_SOURCE_REF',`${path}/sourceRef`,'Provide exactly one present tempKey or recordId member containing a nonempty STRING with its exact published identity; no coercion or normalization is performed.'));else if(evidence.sourceRef.tempKey){const target=responseRecordIndex.get(String(evidence.sourceRef.tempKey));if(!target||target.collection!=='sources')issues.push(issue('UNRESOLVED_EVIDENCE_SOURCE',`${path}/sourceRef`,'Evidence source must resolve to a response source record.'));}else if(!workflow.deferredDefinitionCorrectionEvidenceReferenceState(project,promptRecord,{sourceId:String(evidence.sourceRef.recordId)}).sufficient)issues.push(issue('UNRESOLVED_EVIDENCE_SOURCE',`${path}/sourceRef`,'Evidence source must resolve to one compatible current sources record in this project; omit sourceRef when no valid source applies.'));else if(!operationProvidesReference(promptRecord,'sources',evidence.sourceRef.recordId))issues.push(issue('CONTEXT_REFERENCE_OUT_OF_SCOPE',`${path}/sourceRef`,'The controlling operation did not provide this sources record. Use a supplied current source identity, a permitted same-response source tempKey, or omit sourceRef.'));}}
    if(evidence.attachmentRef!==undefined){if(!object(evidence.attachmentRef))issues.push(issue('INVALID_EVIDENCE_ATTACHMENT_REF',`${path}/attachmentRef`,'attachmentRef must be a relationship object.'));else{unknownKeys(evidence.attachmentRef,schema.RESPONSE_RELATIONSHIP_REFERENCE_KEYS,`${path}/attachmentRef`,issues);if(!validResponseIdentity(evidence.attachmentRef))issues.push(issue('INVALID_EVIDENCE_ATTACHMENT_REF',`${path}/attachmentRef`,'Provide exactly one present tempKey or recordId member containing a nonempty STRING with its exact published identity; no coercion or normalization is performed.'));else if(evidence.attachmentRef.tempKey&&!attachmentIndex.has(String(evidence.attachmentRef.tempKey)))issues.push(issue('UNRESOLVED_EVIDENCE_ATTACHMENT',`${path}/attachmentRef`,'Attachment reference must resolve to supplied, application-verified bytes.'));else if(evidence.attachmentRef.recordId&&!workflow.deferredDefinitionCorrectionEvidenceReferenceState(project,promptRecord,{attachmentId:String(evidence.attachmentRef.recordId)}).sufficient)issues.push(issue('UNRESOLVED_EVIDENCE_ATTACHMENT',`${path}/attachmentRef`,'Canonical attachment must resolve to compatible current artifacts with application-verified byte custody; reselect or restore its exact bytes, or omit attachmentRef when no valid attachment applies.'));else if(evidence.attachmentRef.recordId&&!operationProvidesReference(promptRecord,'artifacts',evidence.attachmentRef.recordId))issues.push(issue('CONTEXT_REFERENCE_OUT_OF_SCOPE',`${path}/attachmentRef`,'The controlling operation did not provide this artifact in its read context, supplied-material inventory, or file handoff. Use a supplied current artifact identity, a verified same-response attachment tempKey, or omit attachmentRef.'));}}
  });

  if(object(envelope.records))for(const [collection,list] of Object.entries(envelope.records))if(Array.isArray(list))list.forEach((record,index)=>{
    const path=`/records/${pointerEscape(collection)}/${index}`;
    const definition=schema.RECORD_SCHEMAS[collection];
    for(const evidenceRef of safe(record?.evidenceRefs))if(!evidenceIndex.has(String(evidenceRef)))issues.push(issue('UNRESOLVED_EVIDENCE_REFERENCE',`${path}/evidenceRefs`,`Evidence reference ${evidenceRef} does not exist.`));
    const hasAgentData=object(record?.fields)&&Object.keys(record.fields).some(name=>definition?.fieldDefinitions?.[name]?.provenanceRequired);
    if(hasAgentData&&!safe(record.evidenceRefs).length)issues.push(issue('MISSING_PROVENANCE',`${path}/evidenceRefs`,'Agent-produced canonical record data requires at least one evidence reference.'));
    if(collection==='verification'&&typeof record?.fields?.VERIFIER_CONTEXT_ID==='string'){
      const independence=workflow.evaluateContextIndependence(project,{role:'VERIFICATION',iterationId:envelope.scope?.iterationId||envelope.scope?.confirmationIterationId,runId:record.relationships?.RUN_ID?.recordId||envelope.scope?.runId,verifierContextId:record.fields.VERIFIER_CONTEXT_ID});
      if(independence.code===schema.VERIFICATION_CONTEXT_CONTRACT.mismatchCode)issues.push(issue(independence.code,`${path}/fields/VERIFIER_CONTEXT_ID`,independence.reasons.join(' ')+' Use the independent verifier context supplied for the target run in the current manifest.'));
      else if(independence.determination==='EXTERNALLY_SUPPORTED'&&String(promptRecord?.scope?.contextId||'').trim())issues.push(issue('VERIFIER_CONTEXT_UNREGISTERED',`${path}/fields/VERIFIER_CONTEXT_ID`,'The verifier context is neither the application-issued context for the target run nor its registered identifier. Use the application-issued verifier context from the current saved manifest.'));
    }
    // Stage 06 defines tests before candidate/product bytes necessarily exist.
    // Artifact availability is execution readiness owned by testExecutionPlan()/workflow gates.
    // Explicit current artifactId bindings are still validated above; future CURRENT_PRODUCT/CURRENT_SCOPE bindings stay declarative until execution.
    if(object(record?.relationships))for(const [name,reference] of Object.entries(record.relationships)){
      const expectedCollection=definition?.relationships?.[name];
      if(!expectedCollection||!object(reference))continue;
      if(reference.tempKey){
        const target=responseRecordIndex.get(String(reference.tempKey));
        if(!target)issues.push(issue('UNRESOLVED_RELATIONSHIP',`${path}/relationships/${pointerEscape(name)}`,`Temporary relationship ${reference.tempKey} does not exist.`));
        else if(target.collection!==expectedCollection)issues.push(issue('WRONG_RELATIONSHIP_TYPE',`${path}/relationships/${pointerEscape(name)}`,`${name} must refer to ${expectedCollection}, not ${target.collection}.`));
      }else if(reference.recordId){
        const exists=workflow.records(project,expectedCollection,{active:true}).some(existing=>workflow.recordId(existing,expectedCollection)===String(reference.recordId));
        if(!exists)issues.push(issue('UNRESOLVED_RELATIONSHIP',`${path}/relationships/${pointerEscape(name)}`,`Canonical ${expectedCollection} record ${reference.recordId} does not exist.`));
        else if(!operationProvidesReference(promptRecord,expectedCollection,reference.recordId))issues.push(issue('CONTEXT_REFERENCE_OUT_OF_SCOPE',`${path}/relationships/${pointerEscape(name)}`,`The controlling operation did not provide ${expectedCollection} record ${reference.recordId}.`));
      }
    }
  });

  // A batch cannot create two current observations for the same logical
  // target. This uses the same target identity as confirmed supersession.
  for(const [collection,rows] of Object.entries(envelope.records||{})){
    const seen=new Set();
    for(const [index,row] of safe(rows).entries()){
      const fields={...(row?.fields||{})};
      for(const [name,reference] of Object.entries(row?.relationships||{}))fields[name]=reference?.recordId||(reference?.tempKey?`TEMP:${reference.tempKey}`:'');
      const target=workflow.scopedObservationIdentity(collection,{fields,scope:envelope.scope});
      if(target&&seen.has(target))issues.push(issue('DUPLICATE_SCOPED_OBSERVATION',`/records/${collection}/${index}`,'The response contains more than one current observation for the same scoped target.'));
      if(target)seen.add(target);
    }
  }
  const verificationPlan=promptRecord?.contextManifest?.verificationBatchPlan;
  if(verificationPlan){const allowedCells=new Set(safe(verificationPlan.triples).map(cell=>[cell.requirementId,cell.runId,cell.testId].join('|')));for(const [index,record] of safe(envelope.records?.verification).entries()){const cell=['REQ_ID','RUN_ID','TEST_ID'].map(key=>record?.relationships?.[key]?.recordId||'').join('|');if(!allowedCells.has(cell))issues.push(issue('VERIFICATION_CELL_OUT_OF_SCOPE',`/records/verification/${index}`, 'The verification cell was not assigned to this operation.'));}}
  const proofTargets=new Set();
  for(const [index,record]of safe(envelope.records?.proofExpressions).entries()){
    if(!object(record))continue;
    const target=record.relationships?.TARGET_PROPOSITION_ID,targetKey=target?.recordId?'record:'+target.recordId:target?.tempKey?'temp:'+target.tempKey:null;if(targetKey&&proofTargets.has(targetKey))issues.push(issue('INVALID_PROOF_EXPRESSION',`/records/proofExpressions/${index}/relationships/TARGET_PROPOSITION_ID`,'A proposition must have exactly one current proof expression.'));if(targetKey)proofTargets.add(targetKey);
    const check=workflow.validateProofExpression(record.fields?.PROPOSED_EXPRESSION,{project,targetPropositionId:record.relationships?.TARGET_PROPOSITION_ID?.recordId,resolveReference:(collection,ref)=>{
      if(ref?.tempKey){const item=responseRecordIndex.get(ref.tempKey);return item?.collection===collection?'TEMP:'+ref.tempKey:null;}
      const id=typeof ref==='string'?ref:ref?.recordId;if(Object.hasOwn(envelope.records||{},collection)&&schema.RECORD_SCHEMAS[collection]?.commitPolicy==='REPLACE_CURRENT_STAGE_SET')return null;return workflow.recordsForCurrentScope(project,collection).some(r=>workflow.recordId(r,collection)===id)?id:null;
    }});
    if(!check.valid)issues.push(issue('INVALID_PROOF_EXPRESSION',`/records/proofExpressions/${index}/fields/PROPOSED_EXPRESSION`,check.reason));
  }

  for(const [index,record]of safe(envelope.records?.applicabilityRecords).entries()){
    const proposed=record.fields?.PROPOSED_ACTIVATION_EXPRESSION;if(proposed===undefined||proposed===null)continue;
    const checked=workflow.validateProofExpression(proposed,{resolveReference:(collection,ref)=>{if(ref?.tempKey){const item=responseRecordIndex.get(ref.tempKey);return item?.collection===collection?'TEMP:'+ref.tempKey:null;}const id=typeof ref==='string'?ref:ref?.recordId;return workflow.recordsForCurrentScope(project,collection).some(row=>workflow.recordId(row,collection)===id)?id:null;}});
    if(!checked.valid)issues.push(issue('INVALID_ACTIVATION_EXPRESSION',`/records/applicabilityRecords/${index}/fields/PROPOSED_ACTIVATION_EXPRESSION`,checked.reason));
  }
  if(Array.isArray(envelope.humanInputRequests))envelope.humanInputRequests.forEach((request,index)=>{
    const path=`/humanInputRequests/${index}`;
    if(!object(request)){issues.push(issue('INVALID_HUMAN_INPUT_REQUEST',path,'Human input request must be an object.'));return;}
    unknownKeys(request,QUESTION_KEYS,path,issues);validateNestedResponseFields(request,'humanInputRequests',path,issues);
    registerTemp(request.temporaryKey,`${path}/temporaryKey`,'question');
    for(const name of ['question','whyRequired','answerType'])if(!String(request[name]??'').trim())issues.push(issue('MISSING_QUESTION_FIELD',`${path}/${name}`,`${name} is required.`));
    if(!ANSWER_TYPES.includes(request.answerType))issues.push(issue('INVALID_ANSWER_TYPE',`${path}/answerType`,`${request.answerType||'MISSING'} is not a supported answerType. Use exactly one of: ${ANSWER_TYPES.join(', ')}.`));
    if(!Array.isArray(request.affectedStageFields))issues.push(issue('INVALID_ARRAY',`${path}/affectedStageFields`,'affectedStageFields must be an array.'));
    if(!Array.isArray(request.affectedRecords))issues.push(issue('INVALID_ARRAY',`${path}/affectedRecords`,'affectedRecords must be an array.'));
    if(!Array.isArray(request.allowedValues))issues.push(issue('INVALID_ARRAY',`${path}/allowedValues`,'allowedValues must be an array.'));else if(['CHOICE','MULTI_CHOICE'].includes(request.answerType)&&(request.allowedValues.length===0||request.allowedValues.some(value=>typeof value!=='string'||!value.trim())||new Set(request.allowedValues).size!==request.allowedValues.length))issues.push(issue('INVALID_ALLOWED_VALUES',`${path}/allowedValues`,'CHOICE and MULTI_CHOICE require non-empty, unique string allowedValues.'));
    if(request.blocking!==undefined&&typeof request.blocking!=='boolean')issues.push(issue('WRONG_VALUE_TYPE',`${path}/blocking`,'blocking must be BOOLEAN when supplied.'));
    for(const name of safe(request.affectedStageFields))if(!Object.hasOwn(schema.STAGE_FIELDS[stageNumber]||{},name))issues.push(issue('UNKNOWN_STAGE_FIELD',`${path}/affectedStageFields`,`${name} is not a Stage ${stageNumber} field.`));
    const clarificationCollections=new Set([...(operationContract?.readCollections||[]),...(operationContract?.agentWritableCollections||[]),...(operationContract?.applicationCollections||[])]);for(const collection of safe(request.affectedRecords))if(!schema.RECORD_SCHEMAS[collection]||!clarificationCollections.has(collection))issues.push(issue('STAGE_SCOPE_VIOLATION',`${path}/affectedRecords`,`${collection} is outside the controlling Stage ${stageNumber} operation context.`));
  });

  if(Array.isArray(envelope.humanAuthorityCandidates))envelope.humanAuthorityCandidates.forEach((candidate,index)=>{
    const path=`/humanAuthorityCandidates/${index}`;
    if(!object(candidate)){issues.push(issue('INVALID_HUMAN_AUTHORITY_CANDIDATE',path,'Human-authority candidate must be an object.'));return;}
    unknownKeys(candidate,HUMAN_AUTHORITY_CANDIDATE_KEYS,path,issues);validateNestedResponseFields(candidate,'humanAuthorityCandidates',path,issues);
    registerTemp(candidate.temporaryKey,`${path}/temporaryKey`,'human-authority-candidate');
    for(const name of ['label','authorityClass','claimedConversationBasis','externalResponsePointer'])if(!String(candidate[name]??'').trim())issues.push(issue('MISSING_HUMAN_AUTHORITY_CANDIDATE_FIELD',`${path}/${name}`,`${name} is required.`));
    if(!Object.hasOwn(candidate,'value'))issues.push(issue('MISSING_HUMAN_AUTHORITY_CANDIDATE_VALUE',`${path}/value`,'value is required, including explicit null/false/zero when that is the reported human answer.'));
    if(!HUMAN_AUTHORITY_CLASSES.includes(candidate.authorityClass))issues.push(issue('INVALID_HUMAN_AUTHORITY_CLASS',`${path}/authorityClass`,`authorityClass must be ${HUMAN_AUTHORITY_CLASSES.join(' or ')}.`));
    if(!Array.isArray(candidate.affectedStageFields))issues.push(issue('INVALID_ARRAY',`${path}/affectedStageFields`,'affectedStageFields must be an array.'));
    if(!Array.isArray(candidate.affectedRecords))issues.push(issue('INVALID_ARRAY',`${path}/affectedRecords`,'affectedRecords must be an array.'));
    for(const name of safe(candidate.affectedStageFields))if(!Object.hasOwn(schema.STAGE_FIELDS[stageNumber]||{},name))issues.push(issue('UNKNOWN_STAGE_FIELD',`${path}/affectedStageFields`,`${name} is not a Stage ${stageNumber} field.`));
    const candidateCollections=new Set([...(operationContract?.readCollections||[]),...(operationContract?.agentWritableCollections||[]),...(operationContract?.applicationCollections||[])]);for(const collection of safe(candidate.affectedRecords))if(!schema.RECORD_SCHEMAS[collection]||!candidateCollections.has(collection))issues.push(issue('STAGE_SCOPE_VIOLATION',`${path}/affectedRecords`,`${collection} is outside the controlling Stage ${stageNumber} operation context.`));
    if(candidate.authorityClass==='HUMAN_DECISION'){
      const purpose=typeof candidate.decisionPurpose==='string'?candidate.decisionPurpose:'',registeredPurpose=schema.HUMAN_DECISION_TARGET_CONTRACT.fields.decisionPurpose.values.includes(purpose);
      if(!registeredPurpose)issues.push(issue('INVALID_HUMAN_DECISION_PURPOSE',`${path}/decisionPurpose`,'decisionPurpose must be a STRING containing exactly one published controlled human-decision purpose; no coercion, trimming, or case normalization is performed.'));
      if(!String(candidate.targetFamily||'').trim())issues.push(issue('MISSING_HUMAN_DECISION_TARGET',`${path}/targetFamily`,'targetFamily is required for HUMAN_DECISION.'));
      if(!String(candidate.targetId||'').trim())issues.push(issue('MISSING_HUMAN_DECISION_TARGET',`${path}/targetId`,'targetId is required for HUMAN_DECISION.'));
      if(registeredPurpose&&String(candidate.targetFamily||'').trim()&&String(candidate.targetId||'').trim()){
        const target=workflow.humanDecisionTargetState(project,{purpose,targetFamily:candidate.targetFamily,targetId:candidate.targetId,value:candidate.value});
        if(!target.valid)issues.push(issue(target.reason,`${path}/targetId`,'A HUMAN_DECISION target must match the published humanDecisionTargetContract and exact current application-provided subject. Correct the controlled target; use HUMAN only when the answer is an ordinary human fact or preference.'));
        else if(target.form!=='CURRENT_JOB'){
          const targets=target.form==='ARTIFACT_SET_SELECTION'?candidate.value:[candidate.targetId];
          if(targets.some(id=>!operationProvidesReference(promptRecord,candidate.targetFamily,id)))issues.push(issue('CONTEXT_REFERENCE_OUT_OF_SCOPE',`${path}/targetId`,'The controlling operation did not supply this human-decision target. Use the exact subject identities supplied in its permitted current context; never invent a target or borrow a withheld identity.'));
        }
      }
    }
    else if(candidate.decisionPurpose!==undefined||candidate.targetFamily!==undefined||candidate.targetId!==undefined)issues.push(issue('HUMAN_CANDIDATE_DECISION_FIELDS',path,'Decision-specific fields are permitted only when authorityClass is HUMAN_DECISION.'));
  });

  if(Array.isArray(envelope.unresolved))envelope.unresolved.forEach((item,index)=>{const path=`/unresolved/${index}`;if(!object(item)){issues.push(issue('INVALID_UNRESOLVED',path,'Unresolved item must be an object.'));return;}unknownKeys(item,UNRESOLVED_KEYS,path,issues);validateNestedResponseFields(item,'unresolved',path,issues);if(!UNRESOLVED_KINDS.includes(item.kind))issues.push(issue('INVALID_UNRESOLVED_KIND',`${path}/kind`,`Unresolved kind must be exactly one of: ${UNRESOLVED_KINDS.join(', ')}.`));for(const key of ['temporaryKey','description','whyBlocking'])if(!String(item[key]??'').trim())issues.push(issue('MISSING_UNRESOLVED_FIELD',`${path}/${key}`,`${key} is required.`));if(!Array.isArray(item.affectedStageFields)||!Array.isArray(item.affectedRecords))issues.push(issue('INVALID_UNRESOLVED_TARGETS',path,'affectedStageFields and affectedRecords must be arrays.'));if(item.blocking!==undefined&&typeof item.blocking!=='boolean')issues.push(issue('WRONG_VALUE_TYPE',`${path}/blocking`,'blocking must be BOOLEAN when supplied.'));});
  if(Array.isArray(envelope.warnings))envelope.warnings.forEach((item,index)=>{const path=`/warnings/${index}`;if(!object(item)){issues.push(issue('INVALID_WARNING',path,'Warning must be an object.'));return;}unknownKeys(item,WARNING_KEYS,path,issues);validateNestedResponseFields(item,'warnings',path,issues);for(const key of ['code','message','path'])if(!String(item[key]??'').trim())issues.push(issue('MISSING_WARNING_FIELD',`${path}/${key}`,`${key} is required.`));});

  if(envelope.responseType==='HUMAN_INPUT_REQUIRED'){
    if(!safe(envelope.humanInputRequests).length)issues.push(issue('MISSING_HUMAN_INPUT_REQUESTS','/humanInputRequests','HUMAN_INPUT_REQUIRED must include at least one question.'));
    else if(!safe(envelope.humanInputRequests).some(request=>request.blocking!==false))issues.push(issue('MISSING_BLOCKING_HUMAN_INPUT_REQUEST','/humanInputRequests','HUMAN_INPUT_REQUIRED must include at least one blocking human-authority question.'));
    if(safe(envelope.humanAuthorityCandidates).length)issues.push(issue('MIXED_RESPONSE_TYPE','/humanAuthorityCandidates','HUMAN_INPUT_REQUIRED cannot also carry human-authority confirmation candidates.'));
    if(Object.keys(envelope.stageData||{}).length)issues.push(issue('MIXED_RESPONSE_TYPE','/stageData','A clarification response cannot also propose canonical stage data.'));
    if(Object.values(envelope.records||{}).some(list=>safe(list).length))issues.push(issue('MIXED_RESPONSE_TYPE','/records','A clarification response cannot also propose canonical records.'));
    if(safe(envelope.unresolved).some(item=>item.blocking!==false))issues.push(issue('MIXED_RESPONSE_TYPE','/unresolved','HUMAN_INPUT_REQUIRED must use humanInputRequests, not a second blocking unresolved channel.'));
  }
  if(envelope.responseType==='DATA_PROPOSAL'){
    if(safe(envelope.humanInputRequests).some(request=>request.blocking!==false))issues.push(issue('MIXED_RESPONSE_TYPE','/humanInputRequests','A DATA_PROPOSAL cannot contain blocking human-input requests.'));
    if(safe(envelope.unresolved).some(item=>item.blocking!==false))issues.push(issue('MIXED_RESPONSE_TYPE','/unresolved','A DATA_PROPOSAL cannot contain blocking unresolved items. Use BLOCKED instead.'));
    const hasData=Object.keys(envelope.stageData||{}).length||Object.values(envelope.records||{}).some(list=>safe(list).length);
    if(!hasData)issues.push(issue('EMPTY_DATA_PROPOSAL','/','DATA_PROPOSAL contains no stage data or records.'));
    if(!safe(envelope.evidence).length)issues.push(issue('MISSING_PROVENANCE','/evidence','DATA_PROPOSAL requires evidence.'));
    if(stageNumber===1&&allowedStageData.has('INPUT_SET_CONTENTS')){
      const captureText=envelope.stageData?.INPUT_SET_CONTENTS;workflow.evaluateIntakeAccounting(project,{capture:captureText,onShapeIssue:item=>issues.push(issue('WRONG_VALUE_TYPE','/stageData/INPUT_SET_CONTENTS'+item.path,item.message)),onReason:reason=>issues.push(issue('INCOMPLETE_INTAKE_ACCOUNTING','/stageData/INPUT_SET_CONTENTS',reason))});
      // Specification 6.5: Stage 01 completion is rejected when a required human-only issue was neither asked nor explicitly
      // deferred. What the application can observe is a question in this response, a human answer the response reports from
      // the conversation, a question or answer already recorded for Stage 01, or the reason stated on the unit itself. A unit
      // left as an unresolved human-only issue with none of these is returned to the agent. This binds new responses only and
      // adds no human step: when the agent asked, or the human's own input defers the matter, nothing is refused.
      if(!safe(envelope.humanInputRequests).length&&!safe(envelope.humanAuthorityCandidates).length&&!['humanInputRequests','humanInputAnswers','humanAuthorityConfirmations'].some(family=>safe(project.projectData?.[family]).some(row=>Number(row?.stage)===1))){
        let capture=null;try{capture=typeof captureText==='string'?JSON.parse(captureText):null;}catch{}
        safe(capture?.units).forEach((unit,index)=>{if(object(unit)&&unit.disposition==='UNRESOLVED_HUMAN_AUTHORITY'&&!(typeof unit.reason==='string'&&unit.reason.trim()))issues.push(issue('HUMAN_ONLY_ISSUE_NOT_ASKED',`/stageData/INPUT_SET_CONTENTS/units/${index}`,`Stage 01 intake unit ${typeof unit.sourceUnitId==='string'?unit.sourceUnitId:index+1} is left as UNRESOLVED_HUMAN_AUTHORITY, but no question to the human is recorded for Stage 01 and the unit states no reason. Ask the human in the conversation and report the answer, including "unknown" or "deferred", in humanAuthorityCandidates; or return the question in humanInputRequests (HUMAN_INPUT_REQUIRED when the answer is needed to define the job, otherwise blocking:false in this DATA_PROPOSAL). If the human's own input already defers the matter, state that in the unit's reason.`));});
      }
    }
    if(stageNumber===4&&allowedCollections.has('requirements')){workflow.evaluateObligationAccounting(project,{envelope,onShapeIssue:detail=>issues.push(issue('WRONG_VALUE_TYPE',detail.path,detail.message)),onReason:reason=>issues.push(issue('INCOMPLETE_OBLIGATION_ACCOUNTING','/records/requirements',reason))});}
  }
  if(envelope.responseType==='BLOCKED'){if(safe(envelope.humanAuthorityCandidates).length)issues.push(issue('MIXED_RESPONSE_TYPE','/humanAuthorityCandidates','BLOCKED cannot carry human-authority confirmation candidates.'));if(Object.keys(envelope.stageData||{}).length||Object.values(envelope.records||{}).some(list=>safe(list).length)||safe(envelope.humanInputRequests).length)issues.push(issue('MIXED_RESPONSE_TYPE','/','BLOCKED must not contain stageData, records, or humanInputRequests.'));if(!safe(envelope.unresolved).length)issues.push(issue('MISSING_BLOCKER_DETAIL','/unresolved','BLOCKED requires structured unresolved detail.'));else if(!safe(envelope.unresolved).some(item=>item.blocking!==false))issues.push(issue('MISSING_BLOCKING_UNRESOLVED','/unresolved','BLOCKED requires at least one actually blocking unresolved item.'));if(safe(envelope.unresolved).some(item=>item.kind==='MISSING_HUMAN_INPUT'))issues.push(issue('WRONG_RECOVERY_CHANNEL','/unresolved','Missing human-authority information must use HUMAN_INPUT_REQUIRED rather than BLOCKED.'));}
  if(envelope.responseType==='EXECUTION_FAILED'){if(safe(envelope.humanAuthorityCandidates).length)issues.push(issue('MIXED_RESPONSE_TYPE','/humanAuthorityCandidates','EXECUTION_FAILED cannot carry human-authority confirmation candidates.'));if(Object.keys(envelope.stageData||{}).length||Object.values(envelope.records||{}).some(list=>safe(list).length)||safe(envelope.humanInputRequests).length)issues.push(issue('MIXED_RESPONSE_TYPE','/','EXECUTION_FAILED must not contain canonical stageData, records, or humanInputRequests.'));if(!safe(envelope.unresolved).length&&!safe(envelope.warnings).length)issues.push(issue('MISSING_FAILURE_DETAIL','/unresolved','EXECUTION_FAILED requires failure detail.'));if(!safe(envelope.unresolved).some(item=>['EXECUTION_FAILURE','TOOL_FAILURE'].includes(item.kind)))issues.push(issue('MISSING_EXECUTION_FAILURE_DETAIL','/unresolved','EXECUTION_FAILED requires an actual execution or tool failure; missing context, authority, evidence, or capability without an attempted failure must use BLOCKED.'));}

  const canonicalEnvelopeSha256=canonical.sha256;
  const priorCanonicalEnvelope=safe(project.projectData.rawResponses).find(record=>record.rawResponseId!==rawResponseId&&!isRecordedResponseRetry(project,record,rawResponseId)&&sameReturnedFileInput(project,record,files)&&record.canonicalEnvelopeSha256===canonicalEnvelopeSha256&&Number(record.stage)===stageNumber&&(record.promptInstructionId||'')===(promptRecord?.instructionId||promptRecord?.promptId||''));if(priorCanonicalEnvelope)issues.push(issue('DUPLICATE_RESPONSE','/',`This canonical envelope already exists as ${priorCanonicalEnvelope.rawResponseId}.`));
  const priorDuplicate=safe(project.projectData.rawResponses).find(record=>record.rawResponseId!==rawResponseId&&!isRecordedResponseRetry(project,record,rawResponseId)&&sameReturnedFileInput(project,record,files)&&record.status!=='PRESERVED'&&record.sha256===rawSha256&&Number(record.stage)===stageNumber&&(record.promptInstructionId||'')===(promptRecord?.instructionId||promptRecord?.promptId||''));
  if(priorDuplicate)issues.push(issue('DUPLICATE_RESPONSE','/',`This exact response was already preserved as ${priorDuplicate.rawResponseId}.`));

  return {valid:issues.every(item=>item.severity!=='ERROR'),issues:Array.from(issues),errorCount:issues.filter(item=>item.severity==='ERROR').length,warningCount:issues.filter(item=>item.severity==='WARNING').length,checkedAt:now(),responseSchema:envelope.schema??null,responseType:envelope.responseType??null,temporaryRecordIndex:responseRecordIndex,temporaryEvidenceIndex:evidenceIndex,temporaryAttachmentIndex:attachmentIndex,canonicalEnvelopeSha256};
}

// The same application-verified byte conversion serves proposal projection and
// canonical promotion. Selected files remain noncanonical until operator commit.
function verifiedReturnedArtifactOptions(project,file,{stage,rawResponseId,scope={}}={}){
  const artifactId=String(file?.artifactId||file?.id||''),filename=file?.name??file?.filename,mediaType=file?.type??file?.mediaType,byteSize=file?.size??file?.byteSize,sha256=file?.sha256;
  workflow.assertArtifactAllocation(project,artifactId);
  const identity={jobId:String(project.job.JOB_ID),artifactId,filename,byteSize,sha256};
  if(globalThis.closedLoopProjectStore?.artifactCustodyState?.(identity)!=='TRUE')throw Object.assign(new Error('Returned-file bytes are missing, changed, or have not been reverified. Select the original bytes in their current slot.'),{code:'RETURNED_ARTIFACT_BYTES_UNVERIFIED'});
  return {stage,artifactId,filename,mediaType,byteSize,sha256,lineage:{rawResponseId,attachmentSlotId:file.attachmentSlotId,...(stage===21?{productId:String(scope.productId||'')}: {})},role:'RETURNED_ATTACHMENT'};
}
function promoteVerifiedReturnedArtifacts(project,{stage,rawRecord,scope={}}={}){
  const members=safe(rawRecord?.files).filter(file=>file.attachmentSlotId).map(file=>verifiedReturnedArtifactOptions(project,file,{stage,rawResponseId:rawRecord.rawResponseId,scope}));
  if(members.length)workflow.registerArtifactBytesBatch(project,members);
  return project;
}

function planProposal(project,envelope,{rawRecord,promptRecord,validationRecord,expectedProjectRevision=Number(project.revision||0),allocationPlan=null}){
  const proposalId=allocationPlan?.proposalId||workflow.allocateInfrastructureId(project,'PARSED-PROPOSAL','responseProposals');
  const allocate=(collection,key,payload,{application=false}={})=>{
    const options={commandId:`VALIDATE_RESPONSE:${validationRecord.validationId}`,targetSlot:String(promptRecord.targetSlot||''),parentId:rawRecord.rawResponseId,payload};
    if(!allocationPlan)return workflow.allocateId(project,collection,options);
    const saved=(application?allocationPlan.applicationAllocations:allocationPlan.tempToCanonical)?.[key],receipt=safe(project.projectData.allocationReceipts).find(row=>row.resultingId===saved?.id&&row.collection===collection&&row.jobNamespace===String(project.job.JOB_ID)&&row.commandId===options.commandId&&row.targetSlot===options.targetSlot&&row.parentId===options.parentId&&row.payloadSha256===hash.sha256Value(payload));
    if(saved?.collection!==collection||!receipt)throw Object.assign(new Error('The candidate lost its response-bound application allocation.'),{code:'PROPOSAL_PLAN_MISMATCH'});
    return saved.id;
  };
  const tempToCanonical={},applicationAllocations={};
  for(const attachment of safe(envelope.attachments)){const match=safe(rawRecord.files).find(file=>String(file?.name??file?.filename??'')===String(attachment.filename||'')&&mediaTypeClaimsAgree(attachment.mediaType,file?.type??file?.mediaType)&&Number(file?.size??file?.byteSize)===Number(attachment.byteSize)&&String(file?.sha256||'').toLowerCase()===String(attachment.sha256||'').toLowerCase());if(match&&attachment.temporaryKey)tempToCanonical[attachment.temporaryKey]={collection:'artifacts',id:String(match.artifactId||match.id)};}
  const evidence=[];
  for(const source of safe(envelope.evidence)){
    const id=allocate('evidenceRecords',source.temporaryKey,source);
    tempToCanonical[source.temporaryKey]={collection:'evidenceRecords',id};
    const fields={EVIDENCE_ID:id,KIND:source.kind,DESCRIPTION:source.description,AUTHORITY_TYPE:source.authorityType||schema.RESPONSE_EVIDENCE_FIELD_MAP.authorityType.defaultWhenOmittedOrEmpty,SOURCE_ID:'UNKNOWN',LOCATION:source.location,CONTENT:source.content,ATTACHMENT_ID:'UNKNOWN',SHA256:'UNKNOWN',STATUS:'PRESERVED'};
    evidence.push({id,stage:Number(envelope.stage),createdAt:Number(envelope.stage)===22||safe(envelope.records?.entailmentReviews).length?validationRecord.createdAt:now(),active:true,scope:clone(promptRecord.scope||{}),fields,...fields,sourceProposalId:proposalId,rawResponseId:rawRecord.rawResponseId,temporaryKey:source.temporaryKey,sourceReference:clone(source.sourceRef||null),attachmentReference:clone(source.attachmentRef||null)});
  }
  for(const [collection,list] of Object.entries(envelope.records||{}))for(const proposed of safe(list)){const id=proposed.targetId?String(proposed.targetId):allocate(collection,proposed.tempKey,proposed);if(proposed.tempKey)tempToCanonical[proposed.tempKey]={collection,id};}
  const canonicalRecords={};
  for(const [collection,list] of Object.entries(envelope.records||{})){
    canonicalRecords[collection]=safe(list).map(proposed=>{
      const definition=schema.RECORD_SCHEMAS[collection];
      const id=proposed.targetId?String(proposed.targetId):tempToCanonical[proposed.tempKey].id;
      const fields={...workflow.applicationInitialFields(collection),...clone(proposed.fields||{})};
      if(['failureTests','regressions'].includes(collection)&&Object.hasOwn(fields,'EXECUTION_COMPATIBILITY')){const normalized=schema.normalizeDeferredDefinitionCompatibility(fields.EXECUTION_COMPATIBILITY,collection);if(!normalized.valid)throw Object.assign(new Error('The compatibility value failed its preserve-exact normalizer.'),{code:'INVALID_DEFERRED_DEFINITION_COMPATIBILITY',issues:normalized.issues});fields.EXECUTION_COMPATIBILITY=normalized.value;}
      if(collection==='tests'&&String(fields.EXECUTION_MODE||'').toUpperCase()==='APPLICATION_DETERMINISTIC'){fields.EXECUTABLE_SPEC_VERSION=testRuntime.SPEC_VERSION;fields.EXECUTABLE_SPEC=testRuntime.normalizeSpec(fields.EXECUTABLE_SPEC);fields.EXECUTABLE_SPEC_SHA256=hash.sha256Value(fields.EXECUTABLE_SPEC);}
      fields[definition.idField]=id;
      const relationships={};
      for(const [name,reference] of Object.entries(proposed.relationships||{})){const target=reference.tempKey?tempToCanonical[reference.tempKey]:{collection:definition.relationships[name],id:String(reference.recordId)};relationships[name]=target.id;fields[name]=target.id;}
      const evidenceRefs=safe(proposed.evidenceRefs).map(ref=>tempToCanonical[ref]?.id).filter(Boolean);
      if(collection==='sourceSearchContracts'){fields.EXECUTION_EVIDENCE_IDS=clone(evidenceRefs);fields.SEARCH_PERFORMER_CAPABILITY_ID='UNKNOWN';}
      return {id,stage:Number(envelope.stage),createdAt:Number(envelope.stage)===22||safe(envelope.records?.entailmentReviews).length&&['observationRecords','entailmentReviews'].includes(collection)||Number(envelope.stage)===6&&['tests','expectedVarianceContracts'].includes(collection)?validationRecord.createdAt:now(),active:true,scope:clone(promptRecord.scope||{}),fields,...fields,relationships,evidenceRefs,notes:proposed.notes||'',temporaryKey:proposed.tempKey||null,targetId:proposed.targetId||null,updateTargetId:proposed.targetId||null,sourceProposalId:proposalId,rawResponseId:rawRecord.rawResponseId};
    });
  }
  for(const evidenceRecord of evidence){
    const source=evidenceRecord.sourceReference;
    if(source?.tempKey)evidenceRecord.fields.SOURCE_ID=evidenceRecord.SOURCE_ID=tempToCanonical[source.tempKey]?.id||'UNKNOWN';else if(source?.recordId)evidenceRecord.fields.SOURCE_ID=evidenceRecord.SOURCE_ID=String(source.recordId);
    if(evidenceRecord.attachmentReference?.tempKey)evidenceRecord.fields.ATTACHMENT_ID=evidenceRecord.ATTACHMENT_ID=tempToCanonical[evidenceRecord.attachmentReference.tempKey]?.id||null;else if(evidenceRecord.attachmentReference?.recordId)evidenceRecord.fields.ATTACHMENT_ID=evidenceRecord.ATTACHMENT_ID=String(evidenceRecord.attachmentReference.recordId);
    if(evidenceRecord.sourceReference&&(evidenceRecord.fields.SOURCE_ID==='UNKNOWN'||evidenceRecord.fields.SOURCE_ID===null))throw new Error('Validated evidence source failed canonical resolution.');if(evidenceRecord.attachmentReference&&(evidenceRecord.fields.ATTACHMENT_ID==='UNKNOWN'||evidenceRecord.fields.ATTACHMENT_ID===null))throw new Error('Validated evidence attachment failed canonical resolution.');
    evidenceRecord.fields.SHA256=evidenceRecord.SHA256=hash.sha256Text(String(evidenceRecord.CONTENT||''));evidenceRecord.sha256=hash.sha256Value(evidenceRecord.fields);
  }
  // Source-bound derivations must see the final canonical evidence preimage,
  // including its content digest, before any receipt captures that source.
  for(const record of evidence)workflow.refreshRecordHashes(record,'evidenceRecords');
  if(['failureTests','regressions'].some(family=>safe(canonicalRecords[family]).length)){
    const projected=promoteVerifiedReturnedArtifacts(cloneProject(project),{stage:Number(envelope.stage),rawRecord,scope:envelope.scope||{}});
    const correctionTarget=promptRecord.contextManifest?.deferredDefinitionCorrectionTarget;
    if(correctionTarget){const state=workflow.deferredDefinitionCorrectionTargetState(project,correctionTarget,{stage:Number(envelope.stage),operation:envelope.operation});if(!state.valid)throw Object.assign(new Error(state.reasons.join(' ')),{code:'INVALID_DEFERRED_DEFINITION_CORRECTION_TARGET'});}
    projected.projectData.evidenceRecords.push(...clone(evidence));
    // Assess the same allocated, relationship-resolved canonical set that commit
    // will apply. Same-response support may bind another proposed record, but it
    // cannot establish its own substantive negative-case evidence.
    for(const [collection,rows] of Object.entries(canonicalRecords)){
      if(!rows.length)continue;
      const policy=schema.RECORD_SCHEMAS[collection]?.commitPolicy,targets=new Set(rows.map(row=>workflow.scopedObservationIdentity(collection,row,project,evidence)).filter(Boolean));
      for(const existing of projected.projectData[collection]){
        const exactCorrection=correctionTarget?.family===collection;
        const replaced=exactCorrection?workflow.recordId(existing,collection)===correctionTarget.recordId:policy==='REPLACE_CURRENT_STAGE_SET'&&Number(existing.stage)===Number(envelope.stage)||policy==='APPEND_SCOPED'&&Number(existing.stage)<=Number(envelope.stage)&&targets.has(workflow.scopedObservationIdentity(collection,existing,project));
        if(workflow.isActiveRecord(existing)&&replaced)existing.active=false;
      }
      for(const row of rows){const replacement=clone(row);if(row.updateTargetId){const index=projected.projectData[collection].findIndex(existing=>workflow.recordId(existing,collection)===row.id);if(index>=0)projected.projectData[collection][index]={...projected.projectData[collection][index],...replacement,fields:{...projected.projectData[collection][index].fields,...replacement.fields}};else projected.projectData[collection].push(replacement);}else projected.projectData[collection].push(replacement);}
    }
    for(const family of ['failureTests','regressions'])safe(canonicalRecords[family]).forEach((subject,index)=>{
      const assessment=workflow.deferredDefinitionCompatibilityState(projected,subject,family,{authorContext:{rawRecord,promptRecord,envelope,proposalId},proposedEvidence:evidence,tempToCanonical});
      if(!assessment.compatible){const details=assessment.issues?.length?assessment.issues:[{code:'INVALID_DEFERRED_DEFINITION_COMPATIBILITY',path:'/',message:assessment.reasons.join(' ')}],issues=details.map(detail=>({code:detail.code||'INVALID_DEFERRED_DEFINITION_COMPATIBILITY',path:`/records/${family}/${index}/fields/EXECUTION_COMPATIBILITY`+(detail.path&&detail.path!=='/'?detail.path:''),message:detail.message}));throw Object.assign(new Error(issues.map(detail=>detail.message).join(' ')),{code:'INVALID_DEFERRED_DEFINITION_COMPATIBILITY',issues});}
    });
  }
  workflow.stageSixNativeInputMembership(project,{tests:safe(canonicalRecords.tests),promptRecord});
  const currentAndProposedPropositions=[...workflow.recordsForCurrentScope(project,'propositions'),...safe(canonicalRecords.propositions)];
  for(const test of safe(canonicalRecords.tests)){
    const requirementId=String(test.fields?.REQ_ID||test.relationships?.REQ_ID||'');
    const proposition=currentAndProposedPropositions.find(item=>String(item.fields?.REQUIREMENT_ID||item.relationships?.REQUIREMENT_ID||'')===requirementId);
    test.fields.TARGET_PROPOSITION_IDS=proposition?[workflow.recordId(proposition,'propositions')]:[];
    test.TARGET_PROPOSITION_IDS=test.fields.TARGET_PROPOSITION_IDS;
    test.fields.SEMANTIC_REVIEW_IDS=[];
    test.SEMANTIC_REVIEW_IDS=test.fields.SEMANTIC_REVIEW_IDS;
    test.fields.RELEASE_BEARING=false;
    test.RELEASE_BEARING=test.fields.RELEASE_BEARING;
  }
  for(const record of safe(canonicalRecords.applicabilityRecords)){
    const proposed=record.fields.PROPOSED_ACTIVATION_EXPRESSION;if(!proposed)continue;
    const checked=workflow.validateProofExpression(proposed,{resolveReference:(collection,ref)=>ref?.tempKey?(tempToCanonical[ref.tempKey]?.collection===collection?tempToCanonical[ref.tempKey].id:null):(typeof ref==='string'?ref:ref?.recordId)});if(!checked.valid)throw new Error(checked.reason);
    record.fields.NORMALIZED_ACTIVATION_EXPRESSION=checked.normalized;record.NORMALIZED_ACTIVATION_EXPRESSION=checked.normalized;
  }
  for(const expression of safe(canonicalRecords.proofExpressions)){
    const normalized=workflow.validateProofExpression(expression.fields.PROPOSED_EXPRESSION,{resolveReference:(collection,ref)=>ref?.tempKey?(tempToCanonical[ref.tempKey]?.collection===collection?tempToCanonical[ref.tempKey].id:null):(typeof ref==='string'?ref:ref?.recordId)});if(!normalized.valid)throw new Error(normalized.reason);
    expression.fields.NORMALIZED_EXPRESSION=normalized.normalized;
    expression.NORMALIZED_EXPRESSION=expression.fields.NORMALIZED_EXPRESSION;
    expression.fields.SEMANTIC_EQUIVALENCE_DISPOSITION='UNKNOWN';
    expression.SEMANTIC_EQUIVALENCE_DISPOSITION=expression.fields.SEMANTIC_EQUIVALENCE_DISPOSITION;
    expression.fields.ACCEPTED_SEMANTIC_REVIEW_IDS=[];
    expression.ACCEPTED_SEMANTIC_REVIEW_IDS=expression.fields.ACCEPTED_SEMANTIC_REVIEW_IDS;
  }
  const semanticScope=safe(canonicalRecords.semanticReviews).length||safe(canonicalRecords.semanticChallenges).length?workflow.scopeForStageBinding(project,Number(envelope.stage),{bindingScope:{...workflow.currentScope(project),...Object.fromEntries(Object.entries(promptRecord?.scope||{}).filter(([key])=>key!=='projectRevision'))}}):null;
  const materialityBinding=promptRecord?.contextManifest?.comparisonMaterialityBinding;
  if(materialityBinding){
    if(!workflow.comparisonMaterialityBindingCurrent(project,materialityBinding))throw Object.assign(new Error('The bound comparison review target changed.'),{code:'STALE_COMPARISON_MATERIALITY_TARGET'});
    const review=safe(canonicalRecords.semanticReviews)[0],materiality=safe(canonicalRecords.materialityReviews)[0],independence=workflow.semanticReviewIndependence(project,materialityBinding,promptRecord.operationReservationId,rawRecord.rawResponseId);
    if(!review||!materiality||independence.determination!=='APPLICATION_ESTABLISHED')throw Object.assign(new Error('The comparison review record set or independence is invalid.'),{code:'COMPARISON_MATERIALITY_INDEPENDENCE'});
    const result=String(review.fields.RESULT),accepted=String(materiality.fields.PROPOSED_MATERIALITY),reviewValues={REVIEWED_RECORD_IDS:clone(materialityBinding.reviewedRecordIds),REVIEWED_HASHES:clone(materialityBinding.reviewedRecordHashes),AUTHOR_CONTEXT_ID:materialityBinding.authorContextId,REVIEWER_CONTEXT_ID:materialityBinding.reviewerContextId,RECONCILER_CONTEXT_ID:materialityBinding.mode==='MATERIALITY_RECONCILE'?materialityBinding.reviewerContextId:'',AUTHOR_RESERVATION_ID:materialityBinding.authorReservationId,REVIEWER_RESERVATION_ID:promptRecord.operationReservationId,RECONCILER_RESERVATION_ID:materialityBinding.mode==='MATERIALITY_RECONCILE'?promptRecord.operationReservationId:'',INDEPENDENCE_DETERMINATION:independence.determination,INDEPENDENCE_DIMENSIONS:clone(independence.dimensions),ACCEPTED_DISPOSITION:result,RECONCILIATION_STATUS:materialityBinding.mode==='MATERIALITY_RECONCILE'?(result==='ACCEPTED'&&accepted!=='UNKNOWN'?'RESOLVED':'REQUIRED'):result==='DISAGREED'?'REQUIRED':'NOT_REQUIRED',SCOPE:clone(semanticScope),GATE_EFFECT:result==='ACCEPTED'&&accepted==='NONMATERIAL'?'ALLOW_IF_OTHER_GATES_PASS':'BLOCK'};
    for(const [name,value] of Object.entries(reviewValues)){review.fields[name]=value;review[name]=value;}
    const materialityValues={TARGET_ID:materialityBinding.targetId,TARGET_FAMILY:'comparisons',TARGET_SHA256:materialityBinding.targetSha256,ACCEPTED_MATERIALITY:result==='ACCEPTED'?accepted:'UNKNOWN',REVIEW_ID:review.id,SCOPE:clone(promptRecord.scope),GATE_CONSEQUENCE:reviewValues.GATE_EFFECT,STATUS:result==='ACCEPTED'?'ACCEPTED':'UNRESOLVED'};
    for(const [name,value] of Object.entries(materialityValues)){materiality.fields[name]=value;materiality[name]=value;}
  }
  for(const review of safe(canonicalRecords.semanticReviews)){
    if(!materialityBinding&&schema.SEMANTIC_STAGE_OPERATIONS[Number(envelope.stage)]?.reviewOperations.includes(String(envelope.operation))){const binding=promptRecord?.contextManifest?.semanticReviewBinding;if(!binding||binding.bindingStatus!=='BOUND'||!String(binding.authorContextId||'').trim()||!String(binding.reviewerContextId||'').trim()||!safe(binding.reviewedRecordIds).length)throw new Error('Stage 05 semantic review is missing its application-bound author/reviewer context and reviewed target set.');const author=String(binding.authorContextId),reviewer=String(binding.reviewerContextId),registered=workflow.records(project,'freshContexts').filter(r=>workflow.isActiveRecord(r)&&Number(r.stage)===Number(envelope.stage)),authorRecord=registered.find(r=>workflow.recordId(r,'freshContexts')===author),reviewerRecord=registered.find(r=>workflow.recordId(r,'freshContexts')===reviewer&&String(r.source||'').endsWith('_REVIEWER_CONTEXT'));const independence=[19,26].includes(Number(envelope.stage))?workflow.semanticReviewIndependence(project,binding,promptRecord.operationReservationId,rawRecord.rawResponseId):workflow.evaluateContextIndependence(project,{role:'SEMANTIC_REVIEW',reviewerContextId:reviewer,productionContextId:author}),independent=independence.determination==='APPLICATION_ESTABLISHED'&&([19,26].includes(Number(envelope.stage))||Boolean(authorRecord&&reviewerRecord&&author!==reviewer));review.fields.REVIEWED_RECORD_IDS=clone(binding.reviewedRecordIds);review.REVIEWED_RECORD_IDS=review.fields.REVIEWED_RECORD_IDS;review.fields.REVIEWED_HASHES=clone(binding.reviewedRecordHashes||[]);review.REVIEWED_HASHES=review.fields.REVIEWED_HASHES;review.fields.AUTHOR_CONTEXT_ID=author;review.AUTHOR_CONTEXT_ID=author;review.fields.REVIEWER_CONTEXT_ID=reviewer;review.REVIEWER_CONTEXT_ID=reviewer;review.fields.RECONCILER_CONTEXT_ID='';review.RECONCILER_CONTEXT_ID='';review.fields.AUTHOR_RESERVATION_ID=binding.authorReservationId||'';review.AUTHOR_RESERVATION_ID=review.fields.AUTHOR_RESERVATION_ID;review.fields.REVIEWER_RESERVATION_ID=promptRecord.operationReservationId||'';review.REVIEWER_RESERVATION_ID=review.fields.REVIEWER_RESERVATION_ID;review.fields.RECONCILER_RESERVATION_ID='';review.RECONCILER_RESERVATION_ID='';review.fields.INDEPENDENCE_DETERMINATION=independent?'APPLICATION_ESTABLISHED':independence.determination;review.INDEPENDENCE_DETERMINATION=review.fields.INDEPENDENCE_DETERMINATION;review.fields.INDEPENDENCE_DIMENSIONS=clone(independence.dimensions||[{dimension:'APPLICATION_SESSION_DISTINCTNESS',required:true,basis:review.fields.INDEPENDENCE_DETERMINATION,evidence:[reviewer,author].filter(Boolean)},...['APPLICATION_INPUT_ISOLATION','USER_TRANSFER_CONFORMITY','EXTERNAL_CONTEXT_IDENTIFIER_DISTINCTNESS','PROVIDER_CONTEXT_INDEPENDENCE','EXECUTOR_OR_REVIEWER_ROLE_SEPARATION','ENVIRONMENT_INDEPENDENCE'].map(dimension=>({dimension,required:false,basis:'UNKNOWN',evidence:[],limitation:'Not evaluated for this review stage.'}))]);review.INDEPENDENCE_DIMENSIONS=review.fields.INDEPENDENCE_DIMENSIONS;const result=String(review.fields.RESULT||'UNKNOWN').toUpperCase();review.fields.ACCEPTED_DISPOSITION=result==='ACCEPTED'?'ACCEPTED':result==='REJECTED'?'REJECTED':result==='PARTIAL'?'PARTIAL':result==='DISAGREED'?'DISAGREED':'UNKNOWN';review.ACCEPTED_DISPOSITION=review.fields.ACCEPTED_DISPOSITION;review.fields.RECONCILIATION_STATUS=result==='DISAGREED'?'REQUIRED':'NOT_REQUIRED';review.RECONCILIATION_STATUS=review.fields.RECONCILIATION_STATUS;review.fields.SCOPE=clone(semanticScope);review.SCOPE=review.fields.SCOPE;review.fields.GATE_EFFECT=independent&&result==='ACCEPTED'?'ALLOW_IF_OTHER_GATES_PASS':'BLOCK';review.GATE_EFFECT=review.fields.GATE_EFFECT;}
  }
  for(const challenge of safe(canonicalRecords.semanticChallenges)){
    const binding=promptRecord?.contextManifest?.semanticReviewBinding;
    if(!binding||binding.bindingStatus!=='BOUND'||!binding.authorContextId||!binding.reviewerContextId)throw new Error('Semantic challenge lacks its application-bound author and reviewer.');
    const independence=workflow.evaluateContextIndependence(project,{role:'SEMANTIC_REVIEW',reviewerContextId:binding.reviewerContextId,productionContextId:binding.authorContextId}),result=String(challenge.fields.DISPOSITION||'UNKNOWN'),values={TRIGGER:envelope.operation,REVIEWED_TARGET_ID:binding.authorChangeId||binding.reviewedRecordIds?.[0]||'',AUTHOR_CONTEXT_ID:binding.authorContextId,REVIEWER_CONTEXT_ID:binding.reviewerContextId,AUTHOR_RESERVATION_ID:'',REVIEWER_RESERVATION_ID:promptRecord.operationReservationId||'',INDEPENDENCE_DETERMINATION:independence.determination,RECONCILIATION_ID:'',SCOPE:clone(semanticScope),STATUS:result};
    for(const [name,value] of Object.entries(values)){challenge.fields[name]=value;challenge[name]=value;}
  }
  for(const observation of safe(canonicalRecords.observationRecords)){
    observation.scope=clone(workflow.currentScope(project));
    observation.fields.OBSERVATION_ORIGIN='AGENT_SEMANTIC_OBSERVATION';observation.OBSERVATION_ORIGIN=observation.fields.OBSERVATION_ORIGIN;
    observation.fields.SUBMITTING_ACTOR_OR_RUNTIME='EXTERNAL_REVIEWER';observation.SUBMITTING_ACTOR_OR_RUNTIME=observation.fields.SUBMITTING_ACTOR_OR_RUNTIME;
    observation.fields.EPISTEMIC_BASIS='EXTERNALLY_SUPPORTED';observation.EPISTEMIC_BASIS=observation.fields.EPISTEMIC_BASIS;
    observation.fields.FRESHNESS_STATUS='CURRENT';observation.FRESHNESS_STATUS=observation.fields.FRESHNESS_STATUS;
    observation.fields.CURRENT_SCOPE=clone(promptRecord.scope||{});observation.CURRENT_SCOPE=observation.fields.CURRENT_SCOPE;
    observation.fields.RAW_OR_NATIVE_PROVENANCE=rawRecord.rawResponseId;observation.RAW_OR_NATIVE_PROVENANCE=observation.fields.RAW_OR_NATIVE_PROVENANCE;
  }
  for(const entailment of safe(canonicalRecords.entailmentReviews))entailment.scope=clone(workflow.currentScope(project));
  // Preserve the original AGENT string; only application-owned metadata is derived.
  const externalObservationDerivations=new Map();
  if(safe(canonicalRecords.observationRecords).length){
    const projected=promoteVerifiedReturnedArtifacts(cloneProject(project),{stage:Number(envelope.stage),rawRecord,scope:envelope.scope||{}});
    projected.projectData.evidenceRecords.push(...clone(evidence));
    for(const observation of canonicalRecords.observationRecords){
      const test=workflow.recordsForCurrentScope(projected,'tests').find(row=>workflow.recordId(row,'tests')===observation.relationships?.SUBJECT_ID);
      if(String(workflow.recordValue(test,'EXECUTION_MODE'))!=='EXTERNAL_SYSTEM')continue;
      const support=workflow.externalSystemObservationSupport(projected,observation,{promptRecord,tempToCanonical,evidence:projected.projectData.evidenceRecords,rawRecord});
      for(const [name,value]of Object.entries(support.fields)){observation.fields[name]=clone(value);observation[name]=clone(value);}
      externalObservationDerivations.set(observation.id,{fields:clone(support.fields),sourceBinding:clone(support.canonicalInput),derivationReceipt:clone(support.derivationReceipt)});
    }
  }
  const entailmentDerivations=new Map();
  if(safe(canonicalRecords.entailmentReviews).length){
    const projected=cloneProject(project),context=workflow.entailmentMetadataInputContext({rawRecord,promptRecord,envelope});
    for(const row of safe(canonicalRecords.observationRecords))workflow.refreshRecordHashes(row,'observationRecords');
    projected.projectData.observationRecords=[...workflow.records(projected,'observationRecords'),...safe(canonicalRecords.observationRecords)];projected.projectData.evidenceRecords=[...workflow.records(projected,'evidenceRecords'),...evidence];
    for(const entailment of canonicalRecords.entailmentReviews){const calculation=workflow.entailmentMetadataCalculation(projected,entailment,context);for(const [name,value]of Object.entries(calculation.fields)){entailment.fields[name]=clone(value);entailment[name]=clone(value);}entailment.derivationKey='entailment.metadata';entailment.derivationInput=calculation.canonicalInput;entailment.derivationReceipt=calculation.derivationReceipt;entailmentDerivations.set(entailment.id,calculation);}
  }
  const externalProductDerivations=new Map();
  if(Number(envelope.stage)===22&&envelope.operation==='EXECUTE_EXTERNAL_TEST'&&envelope.responseType==='DATA_PROPOSAL'){
    const projected=promoteVerifiedReturnedArtifacts(cloneProject(project),{stage:22,rawRecord,scope:envelope.scope||{}});
    for(const family of ['observationRecords','entailmentReviews'])projected.projectData[family]=[...workflow.records(projected,family),...safe(canonicalRecords[family])];
    projected.projectData.evidenceRecords=[...workflow.records(projected,'evidenceRecords'),...evidence];
    // Bind the exact canonical representation that the final planner loop and
    // commit retain; a later added content hash must not stale this receipt.
    for(const family of ['observationRecords','entailmentReviews'])for(const row of safe(canonicalRecords[family]))workflow.refreshRecordHashes(row,family);
    const observations=[...safe(canonicalRecords.observationRecords)],linked=new Set(observations.map(row=>row.id));
    for(const review of safe(canonicalRecords.entailmentReviews)){const id=String(review.fields.OBSERVATION_ID||review.relationships?.OBSERVATION_ID||'');if(!linked.has(id)){const row=workflow.recordsForCurrentScope(projected,'observationRecords').find(row=>row.id===id);if(row){observations.push(row);linked.add(id);}}}
    const groups=new Map();for(const observation of observations){const id=String(observation.fields.SUBJECT_ID||observation.relationships?.SUBJECT_ID||''),test=workflow.recordsForCurrentScope(projected,'tests').find(row=>workflow.recordId(row,'tests')===id);if(!test)continue;if(!safe(promptRecord.contextManifest?.readCollections?.tests).some(row=>row.id===id))throw Object.assign(new Error('The test subject was not supplied in this exact external instruction.'),{code:'INVALID_EXTERNAL_PRODUCT_RESULT'});if(String(workflow.recordValue(test,'TEST_TYPE')).toUpperCase()!=='DETERMINISTIC'||String(workflow.recordValue(test,'EXECUTION_MODE')).toUpperCase()==='APPLICATION_DETERMINISTIC')throw Object.assign(new Error('External Stage22 observations must target a current non-native deterministic test.'),{code:'INVALID_EXTERNAL_PRODUCT_RESULT'});if(!groups.has(id))groups.set(id,{test,observations:[]});groups.get(id).observations.push(observation);}
    canonicalRecords.deterministicResults=[];
    for(const [testId,group]of groups){
      const calculation=workflow.externalProductResultCalculation(projected,{test:group.test,observations:group.observations,entailments:workflow.recordsForCurrentScope(projected,'entailmentReviews'),scope:promptRecord.scope,promptRecord,rawRecord,tempToCanonical}),key='external-result:'+testId,id=allocate('deterministicResults',key,{testId,observationIds:calculation.canonicalInput.observationIds,scope:promptRecord.scope},{application:true});applicationAllocations[key]={collection:'deterministicResults',id};
      const fields={RESULT_ID:id,...calculation.fields};
      const row={id,stage:22,createdAt:validationRecord.createdAt,active:true,scope:clone(promptRecord.scope),fields,...fields,relationships:{PRODUCT_ID:calculation.productId,TEST_ID:testId},evidenceRefs:calculation.evidenceIds,sourceProposalId:proposalId,rawResponseId:rawRecord.rawResponseId,temporaryKey:null,source:'APPLICATION_EXTERNAL_RESULT_NORMALIZATION',derivationKey:'stage22.externalResult',derivationInput:calculation.canonicalInput,derivationReceipt:calculation.derivationReceipt};
      canonicalRecords.deterministicResults.push(row);externalProductDerivations.set(id,row);
    }
  }
  if(schema.deferredExecutionFamily(Number(envelope.stage),envelope.operation)&&envelope.responseType==='DATA_PROPOSAL'){
    if(safe(canonicalRecords.regressionExecutions).length!==1)throw new Error('A deferred execution appends exactly one bound receipt.');
    const projected=promoteVerifiedReturnedArtifacts(cloneProject(project),{stage:Number(envelope.stage),rawRecord,scope:envelope.scope||{}});
    workflow.normalizeDeferredReceipt(projected,Number(envelope.stage),envelope.operation,canonicalRecords.regressionExecutions[0],evidence,{binding:promptRecord?.contextManifest?.deferredExecutionBinding,receivedAt:rawRecord.createdAt});
  }
  if(Number(envelope.stage)===6&&schema.SEMANTIC_STAGE_OPERATIONS[6].authorOperations.includes(envelope.operation)){
    const contracts=safe(canonicalRecords.expectedVarianceContracts),proposedTests=safe(canonicalRecords.tests),replacingTests=Object.hasOwn(canonicalRecords,'tests'),tests=replacingTests?proposedTests:workflow.recordsForCurrentScope(project,'tests').map(test=>workflow.expectedVarianceTestMembership(test,promptRecord.scope)),bound=new Set();
    const invalid=(message,path='/records/expectedVarianceContracts')=>{throw Object.assign(new Error(message),{code:'INVALID_EXPECTED_VARIANCE_BINDING',path});};
    for(const [index,record]of contracts.entries()){
      const testId=record.relationships.TEST_ID,test=tests.find(row=>workflow.recordId(row,'tests')===testId);
      if(!test)invalid('Expected variance TEST_ID must resolve to a current test retained by this response; a replaced or missing test cannot receive this contract.');
      if(bound.has(testId))invalid('Return at most one canonical expected variance contract for each test.');bound.add(testId);
      const sourceValue=clone(envelope.records.expectedVarianceContracts[index].fields),normalized=schema.normalizeExpectedVarianceContract(sourceValue,{form:'CANONICAL_FIELDS'});
      const embedded=workflow.recordValue(test,'EXPECTED_VARIANCE_CONTRACT');
      if(embedded!==undefined&&hash.sha256Value(schema.normalizeExpectedVarianceContract(embedded).normalized)!==hash.sha256Value(normalized.normalized))invalid('The direct contract and the same test’s embedded EXPECTED_VARIANCE_CONTRACT disagree. Return one exact meaning through either form, or make both forms identical.');
      record.scope=clone(test.scope);
      workflow.finalizeExpectedVarianceContract(record,test,{form:'CANONICAL_FIELDS',sourceValue,sourcePointer:`/records/expectedVarianceContracts/${index}/fields`,validationId:validationRecord.validationId,frozenAt:validationRecord.createdAt});
    }
    for(const [index,test]of proposedTests.entries()){
      const testId=workflow.recordId(test,'tests'),sourceValue=workflow.recordValue(test,'EXPECTED_VARIANCE_CONTRACT');if(sourceValue===undefined||bound.has(testId))continue;
      const key='expectedVarianceContracts:'+testId,payload={testId,sourceValue,sourcePointer:`/records/tests/${index}/fields/EXPECTED_VARIANCE_CONTRACT`},id=allocate('expectedVarianceContracts',key,payload,{application:true});applicationAllocations[key]={collection:'expectedVarianceContracts',id};
      const fields={VARIANCE_CONTRACT_ID:id},record={id,stage:6,createdAt:validationRecord.createdAt,active:true,scope:clone(test.scope),fields,...fields,relationships:{TEST_ID:testId},evidenceRefs:clone(test.evidenceRefs||[]),source:'APPLICATION_VARIANCE_MATERIALIZATION',sourceProposalId:proposalId,rawResponseId:rawRecord.rawResponseId,temporaryKey:null,targetId:null,updateTargetId:null};
      workflow.finalizeExpectedVarianceContract(record,test,{form:'EMBEDDED',sourceValue,sourcePointer:payload.sourcePointer,validationId:validationRecord.validationId,frozenAt:validationRecord.createdAt});contracts.push(record);bound.add(testId);
    }
    // An omitted family retains its meaning under the new suite membership.
    // An explicitly supplied family still replaces its complete current set.
    if(!Object.hasOwn(envelope.records||{},'expectedVarianceContracts'))for(const input of workflow.expectedVarianceRebindingInputs(project,{suiteScope:promptRecord.scope,excludedTestIds:[...bound],replacingTests})){
      const testId=workflow.recordId(input.test,'tests'),key='expectedVarianceRebind:'+testId,rebind={proposalId,validationId:validationRecord.validationId,rawResponseId:rawRecord.rawResponseId,previousContractId:input.previousContractId,previousContractSha256:input.previousContractSha256,previousTestInputSha256:input.previousTestInputSha256},id=allocate('expectedVarianceContracts',key,{testId,rebind},{application:true});applicationAllocations[key]={collection:'expectedVarianceContracts',id};
      const fields={...clone(input.previousContract.fields),VARIANCE_CONTRACT_ID:id},record={id,stage:6,createdAt:validationRecord.createdAt,active:true,scope:clone(input.test.scope),fields,...fields,relationships:{TEST_ID:testId},evidenceRefs:clone(input.previousContract.evidenceRefs||[]),...(input.previousContract.source?{source:input.previousContract.source}:{}),sourceProposalId:input.sourceProposalId,rawResponseId:input.rawResponseId,temporaryKey:null,targetId:null,updateTargetId:null};
      workflow.finalizeExpectedVarianceContract(record,input.test,{form:input.form,sourceValue:input.sourceValue,sourcePointer:input.sourcePointer,validationId:input.validationId,frozenAt:validationRecord.createdAt,rebind});contracts.push(record);bound.add(testId);
    }
    if(contracts.length)canonicalRecords.expectedVarianceContracts=contracts;
  }
  for(const [collection,items] of Object.entries(canonicalRecords))for(const record of items){const def=schema.RECORD_SCHEMAS[collection];record.contentSha256=hash.contentRecordSha256(record,def.idField);record.recordSha256=hash.recordSha256(record);record.sha256=record.recordSha256;}
  for(const record of evidence)workflow.refreshRecordHashes(record,'evidenceRecords');

  const proposedStageData=clone(envelope.stageData||{});
  const changes=[];
  for(const [recordId,derivation]of entailmentDerivations)for(const [name,value]of Object.entries(derivation.fields))changes.push({origin:'APPLICATION_DERIVATION',jsonPointer:null,rawValueHash:null,normalizerUsed:null,canonicalCollection:'entailmentReviews',canonicalRecordType:'entailmentReviews',canonicalRecordId:recordId,canonicalField:name,relationshipTargetId:null,evidenceIds:clone(canonicalRecords.entailmentReviews.find(row=>row.id===recordId).evidenceRefs||[]),normalizedValue:clone(value),temporaryResponseKey:canonicalRecords.entailmentReviews.find(row=>row.id===recordId).temporaryKey,derivationKey:'entailment.metadata',derivationId:derivation.derivationReceipt.derivationId,derivationReceipt:clone(derivation.derivationReceipt),sourceBinding:clone(derivation.canonicalInput)});
  for(const [recordId,row]of externalProductDerivations)for(const [name,value]of Object.entries(row.fields))if(name!=='RESULT_ID')changes.push({origin:'APPLICATION_DERIVATION',jsonPointer:null,rawValueHash:null,normalizerUsed:null,canonicalCollection:'deterministicResults',canonicalRecordType:'deterministicResults',canonicalRecordId:recordId,canonicalField:name,relationshipTargetId:row.relationships[name]||null,evidenceIds:clone(row.evidenceRefs),normalizedValue:clone(value),temporaryResponseKey:null,derivationKey:'stage22.externalResult',derivationReceipt:clone(row.derivationReceipt),sourceBinding:clone(row.derivationInput)});
  for(const [recordId,derivation]of externalObservationDerivations)for(const [name,value]of Object.entries(derivation.fields))changes.push({origin:'APPLICATION_DERIVATION',jsonPointer:null,rawValueHash:null,normalizerUsed:schema.EXTERNAL_SYSTEM_SUPPORT_CONTRACT.schema,canonicalCollection:'observationRecords',canonicalRecordType:'observationRecords',canonicalRecordId:recordId,canonicalField:name,relationshipTargetId:null,evidenceIds:clone(derivation.fields.SOURCE_EVIDENCE_IDS||[]),normalizedValue:clone(value),temporaryResponseKey:canonicalRecords.observationRecords.find(row=>row.id===recordId).temporaryKey,derivationKey:schema.EXTERNAL_SYSTEM_SUPPORT_CONTRACT.derivationId,derivationReceipt:clone(derivation.derivationReceipt),sourceBinding:clone(derivation.sourceBinding)});
  for(const record of safe(canonicalRecords.sourceSearchContracts))for(const name of ['EXECUTION_EVIDENCE_IDS','SEARCH_PERFORMER_CAPABILITY_ID'])changes.push({origin:'APPLICATION_DERIVATION',jsonPointer:null,rawValueHash:null,normalizerUsed:null,canonicalCollection:'sourceSearchContracts',canonicalRecordType:'sourceSearchContracts',canonicalRecordId:record.id,canonicalField:name,relationshipTargetId:null,evidenceIds:record.evidenceRefs||[],normalizedValue:clone(record.fields[name]),temporaryResponseKey:record.temporaryKey,derivationKey:`sourceSearchContracts.${name}`});
  for(const record of safe(canonicalRecords.expectedVarianceContracts))for(const name of schema.EXPECTED_VARIANCE_CONTRACT.outputFields)changes.push({origin:'APPLICATION_DERIVATION',jsonPointer:null,rawValueHash:null,normalizerUsed:schema.EXPECTED_VARIANCE_CONTRACT.normalizerId,canonicalCollection:'expectedVarianceContracts',canonicalRecordType:'expectedVarianceContracts',canonicalRecordId:record.id,canonicalField:name,relationshipTargetId:name==='TEST_ID'?record.fields.TEST_ID:null,evidenceIds:record.evidenceRefs||[],normalizedValue:clone(record.fields[name]),temporaryResponseKey:record.temporaryKey,derivationKey:schema.EXPECTED_VARIANCE_CONTRACT.derivationId,derivationReceipt:clone(record.derivationReceipt),sourceBinding:clone(record.varianceSource)});
  for(const [name,value] of Object.entries(proposedStageData))changes.push({origin:'AGENT_VALUE',jsonPointer:`/stageData/${pointerEscape(name)}`,...responseValueProvenance(envelope,`/stageData/${pointerEscape(name)}`,value),canonicalCollection:'stageData',canonicalRecordType:'stageData',canonicalRecordId:`STAGE-${String(envelope.stage).padStart(2,'0')}`,canonicalField:name,relationshipTargetId:null,evidenceIds:evidence.map(record=>record.id),normalizedValue:clone(value),temporaryResponseKey:null});
  for(const [collection,list] of Object.entries(canonicalRecords))list.forEach((record,index)=>{const proposed=safe(envelope.records?.[collection])[index];const def=schema.RECORD_SCHEMAS[collection];changes.push({origin:record.updateTargetId?'APPLICATION_RELATIONSHIP_RESOLUTION':'APPLICATION_ID_ALLOCATION',jsonPointer:null,rawValueHash:null,normalizerUsed:null,canonicalCollection:collection,canonicalRecordType:collection,canonicalRecordId:record.id,canonicalField:def.idField,relationshipTargetId:null,evidenceIds:record.evidenceRefs||[],normalizedValue:record.id,temporaryResponseKey:record.temporaryKey});for(const [name,value] of Object.entries(workflow.applicationInitialFields(collection)))if(!Object.prototype.hasOwnProperty.call(proposed?.fields||{},name)&&!Object.hasOwn(externalObservationDerivations.get(record.id)?.fields||{},name))changes.push({origin:'APPLICATION_DERIVATION',jsonPointer:null,rawValueHash:null,normalizerUsed:null,canonicalCollection:collection,canonicalRecordType:collection,canonicalRecordId:record.id,canonicalField:name,relationshipTargetId:null,evidenceIds:record.evidenceRefs||[],normalizedValue:clone(value),temporaryResponseKey:record.temporaryKey,derivationKey:`${collection}.initial.${name}`});if(collection==='tests'&&String(record.fields?.EXECUTION_MODE||'').toUpperCase()==='APPLICATION_DETERMINISTIC'){for(const name of ['EXECUTABLE_SPEC_VERSION','EXECUTABLE_SPEC_SHA256'])changes.push({origin:'APPLICATION_DERIVATION',jsonPointer:null,rawValueHash:null,normalizerUsed:null,canonicalCollection:collection,canonicalRecordType:collection,canonicalRecordId:record.id,canonicalField:name,relationshipTargetId:null,evidenceIds:record.evidenceRefs||[],normalizedValue:clone(record.fields[name]),temporaryResponseKey:record.temporaryKey,derivationKey:`tests.${name}`});}for(const [name,value] of Object.entries(proposed?.fields||{}))changes.push({origin:'AGENT_VALUE',jsonPointer:`/records/${pointerEscape(collection)}/${index}/fields/${pointerEscape(name)}`,...responseValueProvenance(envelope,`/records/${pointerEscape(collection)}/${index}/fields/${pointerEscape(name)}`,value),...(['failureTests','regressions'].includes(collection)&&name==='EXECUTION_COMPATIBILITY'?{normalizerUsed:schema.DEFERRED_DEFINITION_COMPATIBILITY_CONTRACT.version}:collection==='tests'&&name==='EXECUTABLE_SPEC'&&record.fields.EXECUTION_MODE==='APPLICATION_DETERMINISTIC'?{normalizerUsed:testRuntime.NORMALIZATION_CONTRACT.id}:{}),canonicalCollection:collection,canonicalRecordType:collection,canonicalRecordId:record.id,canonicalField:name,relationshipTargetId:null,evidenceIds:record.evidenceRefs||[],normalizedValue:clone(collection==='tests'&&name==='EXECUTABLE_SPEC'&&record.fields.EXECUTION_MODE==='APPLICATION_DETERMINISTIC'?record.fields.EXECUTABLE_SPEC:value),temporaryResponseKey:record.temporaryKey});for(const [name,reference] of Object.entries(proposed?.relationships||{})){const target=reference.tempKey?tempToCanonical[reference.tempKey]?.id:String(reference.recordId);changes.push({origin:'APPLICATION_RELATIONSHIP_RESOLUTION',jsonPointer:`/records/${pointerEscape(collection)}/${index}/relationships/${pointerEscape(name)}`,...responseValueProvenance(envelope,`/records/${pointerEscape(collection)}/${index}/relationships/${pointerEscape(name)}`,reference),canonicalCollection:collection,canonicalRecordType:collection,canonicalRecordId:record.id,canonicalField:name,relationshipTargetId:target,evidenceIds:record.evidenceRefs||[],normalizedValue:target,temporaryResponseKey:record.temporaryKey});}});
  evidence.forEach((record,index)=>{
    const source=safe(envelope.evidence)[index];
    for(const [name,mapping] of Object.entries(schema.RESPONSE_EVIDENCE_FIELD_MAP)){
      if(!Object.hasOwn(source||{},name))continue;
      const pointer=`/evidence/${index}/${pointerEscape(name)}`;
      changes.push({origin:'AGENT_VALUE',jsonPointer:pointer,...responseValueProvenance(envelope,pointer,source[name]),canonicalCollection:'evidenceRecords',canonicalRecordType:'evidenceRecords',canonicalRecordId:record.id,canonicalField:mapping.canonicalField,relationshipTargetId:null,evidenceIds:[],normalizedValue:clone(record.fields[mapping.canonicalField]),temporaryResponseKey:record.temporaryKey});
    }
    for(const [name,field] of [['sourceRef','SOURCE_ID'],['attachmentRef','ATTACHMENT_ID']]){
      if(!Object.hasOwn(source||{},name))continue;
      const pointer=`/evidence/${index}/${name}`,target=record.fields[field];
      changes.push({origin:'APPLICATION_RELATIONSHIP_RESOLUTION',jsonPointer:pointer,...responseValueProvenance(envelope,pointer,source[name]),canonicalCollection:'evidenceRecords',canonicalRecordType:'evidenceRecords',canonicalRecordId:record.id,canonicalField:field,relationshipTargetId:target,evidenceIds:[],normalizedValue:target,temporaryResponseKey:record.temporaryKey});
    }
    changes.push({origin:'APPLICATION_ID_ALLOCATION',jsonPointer:null,rawValueHash:null,normalizerUsed:null,canonicalCollection:'evidenceRecords',canonicalRecordType:'evidenceRecords',canonicalRecordId:record.id,canonicalField:'EVIDENCE_ID',relationshipTargetId:null,evidenceIds:[],normalizedValue:record.id,temporaryResponseKey:record.temporaryKey});
    changes.push({origin:'APPLICATION_HASH',jsonPointer:null,rawValueHash:null,normalizerUsed:null,canonicalCollection:'evidenceRecords',canonicalRecordType:'evidenceRecords',canonicalRecordId:record.id,canonicalField:'SHA256',relationshipTargetId:null,evidenceIds:[],normalizedValue:record.SHA256,temporaryResponseKey:record.temporaryKey});
  });

  return {proposalId,rawResponseId:rawRecord.rawResponseId,validationId:validationRecord.validationId,promptId:promptRecord.instructionId||promptRecord.promptId,promptEngineVersion:promptRecord.promptEngineVersion||null,bodySha256:promptRecord.bodySha256||promptRecord.sha256,promptSha256:promptRecord.bodySha256||promptRecord.sha256,contractSha256:promptRecord.contractSha256,contextSignature:promptRecord.contextSignature,scopeSha256:promptRecord.scopeSha256,jobId:envelope.jobId,stage:Number(envelope.stage),responseSchemaVersion:envelope.schema,responseType:envelope.responseType,createdAt:now(),status:'PENDING_OPERATOR_REVIEW',scope:clone(promptRecord.scope||{}),canonicalEnvelopeSha256:hash.canonicalEnvelopeSha256(envelope),preconditions:proposalPreconditions(project,envelope,promptRecord,expectedProjectRevision),envelope:clone(envelope),proposedStageData,canonicalRecords,evidence,tempToCanonical,applicationAllocations,changes,humanInputRequests:clone(envelope.humanInputRequests||[]),humanAuthorityCandidates:clone(envelope.humanAuthorityCandidates||[]),unresolved:clone(envelope.unresolved||[]),warnings:clone(envelope.warnings||[]),attachments:clone(envelope.attachments||[])};
}

function createReceipt(project,{stage,promptRecord,rawRecord,validationRecord,proposal}){
  const receiptId=workflow.allocateInfrastructureId(project,'RECEIPT','outputReceipts');
  const receipt={receiptId,jobId:project.job.JOB_ID,stage:Number(stage),role:globalThis.closedLoopCore?.STAGES?.[Number(stage)-1]?.role||'UNKNOWN',contextId:promptRecord.scope?.contextId||'NOT APPLICABLE',iteration:promptRecord.scope?.iterationId||'NOT APPLICABLE',runId:promptRecord.scope?.runId||'NOT APPLICABLE',requestDateTime:promptRecord.generatedAt||'UNKNOWN',responseDateTime:rawRecord.createdAt,inputIdentities:[promptRecord.scope?.inputVersion||'UNKNOWN'],sourceSetVersion:promptRecord.scope?.sourceSetVersion||'NOT APPLICABLE',requirementsVersion:promptRecord.scope?.requirementsVersion||'NOT APPLICABLE',instructionVersion:promptRecord.scope?.instructionVersion||'NOT APPLICABLE',testSuiteVersion:promptRecord.scope?.testSuiteVersion||'NOT APPLICABLE',promptInstructionId:promptRecord.instructionId||promptRecord.promptId,promptSha256:promptRecord.sha256||promptRecord.bodySha256,rawResponseId:rawRecord.rawResponseId,rawResponseSha256:rawRecord.sha256,parsedProposalId:proposal?.proposalId||'NONE',validationId:validationRecord.validationId,acceptedCanonicalChangeId:'NONE',rejectedResponseId:'NONE',extractionManifestId:'NONE',outputArtifactIdentity:rawRecord.outputId,files:clone(rawRecord.files||[]),completionState:validationRecord.valid?'PARSED_PENDING_REVIEW':'VALIDATION_FAILED',truncation:validationRecord.issues.some(item=>item.code==='TRUNCATED_RESPONSE'),refusal:false,toolFailures:[],missingAttachments:validationRecord.issues.filter(item=>/ATTACHMENT/.test(item.code)).map(item=>item.message),malformedOutput:!validationRecord.valid,deviations:clone(validationRecord.issues),defects:[],blockers:[],nextRequiredVerificationStage:`STAGE ${String(stage).padStart(2,'0')} RESPONSE REVIEW`,createdAt:now()};
  project.projectData.outputReceipts.push(receipt);return receipt;
}

// A response's declared historical identity is provenance, not authority to
// choose which live request received its application-verified file. Preserve
// that identity for validation while ending only the exact staged attempt.
function stagedPromptBinding(project,descriptor){
 const identity=descriptor?.promptIdentity,promptEngine=globalThis.closedLoopPromptEngine;
 if(!identity)return {prompt:null,code:'RESPONSE_STAGE_UNBOUND_PROMPT'};
 if(String(descriptor.jobId)!==String(project?.job?.JOB_ID))return {prompt:null,code:'RESPONSE_STAGE_FOREIGN_PROJECT'};
 const expected=safe(project.projectData.generatedPrompts).find(record=>!record.invalidatedBy&&Number(record.stage)===Number(descriptor.stage)&&(record.instructionId||record.promptId)===identity.instructionId&&(record.bodySha256||record.sha256)===identity.bodySha256&&record.contractSha256===identity.contractSha256&&record.contextSignature===identity.contextSignature);
 if(!expected||String(expected.jobId)!==String(project.job.JOB_ID))return {prompt:null,code:'RESPONSE_STAGE_PROMPT_IDENTITY_MISMATCH'};
 const binding=promptEngine.promptTransportBinding(project,descriptor.stage,expected.operation,expected.instructionId||expected.promptId,expected.scope);
 if(!binding||binding.operationReservationId!==expected.operationReservationId||!['packageId','operationReservationId','challengeNonce'].every(key=>descriptor[key]===binding[key]))return {prompt:null,code:'RESPONSE_STAGE_TRANSPORT_BINDING_STALE'};
 try{workflow.assertOperationScope(project,Number(descriptor.stage),expected.operation,expected.scope);}catch{return {prompt:null,code:'RESPONSE_STAGE_SCOPE_STALE'};}
 return {prompt:expected,code:'RESPONSE_STAGE_CURRENT_REQUEST'};
}
// Byte custody alone never establishes current request authority. Recovery has
// no captured raw response to supply the explicit restored-candidate binding;
// existing raw/proposal recovery continues through restoredCandidateBinding.
function stagedResponseRecoveryStatus(project,descriptor){
 const identity=descriptor?.promptIdentity;
 // An actual preserved response is historical work, even after its request
 // completes. Match its bytes and original request; a staging ID alone cannot
 // turn a different prompt or nonce into that recorded response.
 const recorded=identity&&safe(project?.projectData?.rawResponses).some(raw=>String(raw.jobId)===String(project?.job?.JOB_ID)&&raw.jobId===descriptor.jobId&&Number(raw.stage)===descriptor.stage&&raw.sha256===descriptor.sha256&&typeof raw.completeRawResponse==='string'&&raw.promptInstructionId===identity.instructionId&&raw.promptBodySha256===identity.bodySha256&&raw.promptContractSha256===identity.contractSha256&&raw.promptContextSignature===identity.contextSignature&&['packageId','operationReservationId','challengeNonce'].every(key=>raw.transport?.[key]===descriptor[key])&&new TextEncoder().encode(raw.completeRawResponse).byteLength===descriptor.byteSize&&hash.rawResponseSha256(raw.completeRawResponse)===descriptor.sha256);
 if(recorded)return {current:null,code:'RESPONSE_STAGE_ALREADY_RECORDED'};
 const result=stagedPromptBinding(project,descriptor);
 if(!result.prompt)return {current:result.code==='RESPONSE_STAGE_UNBOUND_PROMPT'?null:false,code:result.code};
 if((result.prompt.historyActivationId||null)!==(project.historyActivationId||null))return {current:false,code:'RESPONSE_STAGE_HISTORY_ACTIVATION_STALE'};
 return {current:true,code:result.code};
}
// Cleanup requires positive proof of the original governing request and its
// obsolescence. An identity mismatch alone is never permission to remove bytes.
// Storage additionally owns the same-transaction absence-of-reference checks.
function stagedResponseCleanupStatus(project,descriptor){
 const no=code=>({eligible:false,code}),yes=code=>({eligible:true,code});
 if(!schema.validateResponseStagingDescriptor(descriptor).valid)return no('RESPONSE_STAGE_CLEANUP_DESCRIPTOR_INVALID');
 const identity=descriptor.promptIdentity;
 if(!identity||descriptor.jobId!==project?.job?.JOB_ID)return no('RESPONSE_STAGE_CLEANUP_ORIGINAL_REQUEST_UNESTABLISHED');
 const prompt=safe(project?.projectData?.generatedPrompts).find(row=>row.jobId===descriptor.jobId&&Number(row.stage)===descriptor.stage&&(row.instructionId||row.promptId)===identity.instructionId&&(row.bodySha256||row.sha256)===identity.bodySha256&&row.contractSha256===identity.contractSha256&&row.contextSignature===identity.contextSignature);
 if(!prompt||!['packageId','operationReservationId','challengeNonce'].every(key=>typeof descriptor[key]==='string'&&descriptor[key]&&descriptor[key]===prompt[key]))return no('RESPONSE_STAGE_CLEANUP_ORIGINAL_REQUEST_UNESTABLISHED');
 const reservation=safe(project.projectData.operationReservations).find(row=>workflow.recordId(row,'operationReservations')===descriptor.operationReservationId),value=key=>workflow.recordValue(reservation,key),originalRevision=value('RESERVATION_REVISION');
 if(!reservation||value('JOB_ID')!==descriptor.jobId||Number(value('STAGE'))!==descriptor.stage||value('OPERATION')!==prompt.operation||value('PROMPT_ID')!==identity.instructionId||value('PACKAGE_ID')!==descriptor.packageId||value('CHALLENGE_NONCE')!==descriptor.challengeNonce||!Number.isSafeInteger(originalRevision)||originalRevision!==value('EXPECTED_REVISION')||originalRevision!==prompt.scope?.projectRevision||hash.sha256Value(value('SCOPE')||{})!==hash.sha256Value(prompt.scope||{}))return no('RESPONSE_STAGE_CLEANUP_ORIGINAL_REQUEST_UNESTABLISHED');
 if(stagedResponseRecoveryStatus(project,descriptor).code==='RESPONSE_STAGE_ALREADY_RECORDED')return no('RESPONSE_STAGE_ALREADY_RECORDED');
 const status=upper(value('STATUS')),transitions=workflow.RESERVATION_TRANSITIONS||{},known=new Set(Object.values(transitions).flat());
 if(known.has(status)&&!Object.hasOwn(transitions,status))return yes('RESPONSE_STAGE_TERMINAL_REQUEST');
 if(!Object.hasOwn(transitions,status))return no('RESPONSE_STAGE_CLEANUP_STATUS_UNKNOWN');
 if(prompt.invalidatedBy||reservation.invalidatedBy)return yes('RESPONSE_STAGE_INVALIDATED_REQUEST');
 if(Number.isSafeInteger(project.revision)&&project.revision>originalRevision)return yes('RESPONSE_STAGE_RESERVATION_REVISION_STALE');
 try{workflow.assertOperationScope(project,descriptor.stage,prompt.operation,prompt.scope);}catch(error){if(error.code==='STALE_SCOPE')return yes('RESPONSE_STAGE_SCOPE_STALE');return no('RESPONSE_STAGE_CLEANUP_SCOPE_UNESTABLISHED');}
 return no('RESPONSE_STAGE_CURRENT_REQUEST');
}
function stagedValidationPrompt(project,raw,prompt){
 const transport=raw?.transport;
 if(!transport?.stagingId)return prompt;
 if(!raw||String(raw.jobId)!==String(project.job.JOB_ID)||Number(raw.projectRevisionAtCapture)!==Number(project.revision)||!['AUTHORITATIVE_RESPONSE_FILE','NONAUTHORITATIVE_TEXT_FALLBACK'].includes(transport?.authority)||!transport.stagingId||transport.stagingId!==raw.responseFileStagingId||transport.status!=='HASHED_AND_REVERIFIED'||transport.sha256!==raw.sha256||Number(transport.byteSize)!==Number(raw.responseByteSize)||!transport.promptIdentity)return null;
 return stagedPromptBinding(project,{...transport,jobId:raw.jobId,stage:raw.stage}).prompt;
}

// Intake needs an isolated mutable project, not an encoded copy of its retained
// history. Use the same native clone boundary as canonical acceptance; byte and
// revision validation remain unchanged and the source project stays untouched.
// A selected response file whose bytes are not valid UTF-8 has no text that reproduces it, so it cannot become a raw
// response record (those are text bound to the text's digest). The rejected attempt is still recorded: one History event
// with the exact file identity and the staged-byte identity. Accepted work is not touched.
function recordUndecodableResponseFile(project,{stage,promptRecord,transport}={}){const next=cloneProject(project);workflow.ensureShape(next);const prompt=promptRecordFor(next,promptRecord),event=workflow.addHistory(next,'RESPONSE_FILE_REJECTED',{stage:Number(stage),code:'RESPONSE_FILE_NOT_UTF8',promptInstructionId:prompt?.instructionId||prompt?.promptId||null,stagingId:transport?.stagingId||null,rawFilename:transport?.rawFilename||null,mediaType:transport?.mediaType||null,byteSize:Number(transport?.byteSize),sha256:transport?.sha256||null,rawResponseRecorded:false,stagedBytesRetained:true,canonicalAcceptedWorkChanged:false});return {project:next,event};}
function captureRaw(project,{stage,text,promptRecord,contextId='UNKNOWN',files=[],transport=null}={}){
  const next=cloneProject(project);workflow.ensureShape(next);const stageNumber=Number(stage),prompt=promptRecordFor(next,promptRecord);
  if(!Number.isInteger(stageNumber)||stageNumber<1||stageNumber>schema.STAGE_COUNT)throw new Error('A valid stage is required for raw capture.');if(!prompt)throw new Error('The controlling persisted prompt is required for raw capture.');
  const rawResponseId=workflow.allocateInfrastructureId(next,'RAW-RESPONSE','rawResponses'),outputId=workflow.allocateInfrastructureId(next,`STAGE-${String(stageNumber).padStart(2,'0')}-OUTPUT`,'generatedOutputs'),rawText=String(text??''),rawSha256=hash.rawResponseSha256(rawText),createdAt=now();
  const transportRecord=transport&&typeof transport==='object'?clone(transport):{authority:'NONAUTHORITATIVE_TEXT_FALLBACK',materializedAsResponseFile:true};if(Object.hasOwn(transportRecord,'archive')){const observation=schema.validateInboundResponseArchiveObservation(transportRecord.archive);if(!observation.valid||transportRecord.archive.selectionArtifactId!==transportRecord.recoverySelectionArtifactId)throw Object.assign(new Error('Inbound archive observation must preserve the exact original selection identity and registered byte/manifest metadata.'),{code:'INBOUND_ARCHIVE_OBSERVATION_INVALID'});}if(transportRecord?.sha256&&String(transportRecord.sha256)!==rawSha256)throw Object.assign(new Error('Decoded response text does not match the staged response-file SHA-256.'),{code:'RESPONSE_FILE_DECODE_HASH_MISMATCH'});const rawRecord={rawResponseId,outputId,jobId:next.job.JOB_ID,stage:stageNumber,role:globalThis.closedLoopCore?.STAGES?.[stageNumber-1]?.role||'UNKNOWN',contextId:prompt.scope?.contextId||contextId||'NOT APPLICABLE',runId:prompt.scope?.runId||'NOT APPLICABLE',iteration:prompt.scope?.iterationId||'NOT APPLICABLE',promptInstructionId:prompt.instructionId||prompt.promptId,promptBodySha256:prompt.bodySha256||prompt.sha256,promptContractSha256:prompt.contractSha256,promptContextSignature:prompt.contextSignature,promptScope:clone(prompt.scope||{}),createdAt,sha256:rawSha256,completeRawResponse:rawText,files:clone(files),transport:transportRecord,responseFileStagingId:transportRecord.stagingId||null,responseRawFilename:transportRecord.rawFilename||null,responseMediaType:transportRecord.mediaType||null,responseByteSize:Number.isFinite(Number(transportRecord.byteSize))?Number(transportRecord.byteSize):new TextEncoder().encode(rawText).byteLength,status:'PRESERVED',projectRevisionAtCapture:Number(next.revision||0)};
  next.projectData.rawResponses.push(rawRecord);next.projectData.generatedOutputs.push({outputId,rawResponseId,stage:stageNumber,role:rawRecord.role,iteration:rawRecord.iteration,createdAt,sha256:rawSha256,output:rawText,status:'RAW_RESPONSE_PRESERVED'});workflow.addHistory(next,'RAW_RESPONSE_PRESERVED',{stage:stageNumber,rawResponseId,outputId,sha256:rawSha256,promptInstructionId:rawRecord.promptInstructionId});return {project:next,rawRecord,promptRecord:prompt};
}

function prepareCaptured(project,{rawResponseId,promptRecord=null,expectedCommittedRevision=null}={}){
  const next=cloneProject(project);workflow.ensureShape(next);const rawRecord=findRaw(next,rawResponseId);if(!rawRecord)throw new Error('Preserved raw response does not exist.');
  if(rawRecord.status!=='PRESERVED'&&rawRecord.status!=='VALIDATION_FAILED'&&rawRecord.status!=='VALIDATED_PENDING_REVIEW'){const priorReceipt=rawRecord.receiptId?findReceipt(next,rawRecord.receiptId):null,priorProposal=rawRecord.proposalId?findProposal(next,rawRecord.proposalId):null,priorValidation=rawRecord.validationId?findValidation(next,rawRecord.validationId):null;return {project:next,rawRecord,validation:priorValidation,proposal:priorProposal,receipt:priorReceipt,disposition:safe(next.projectData.responseDispositions).find(d=>d.rawResponseId===rawRecord.rawResponseId)||null,idempotent:true};}
  if(rawRecord.status==='VALIDATED_PENDING_REVIEW'&&rawRecord.proposalId){const proposal=findProposal(next,rawRecord.proposalId);try{ensureProposalCurrent(next,proposal);return {project:next,rawRecord,validation:findValidation(next,rawRecord.validationId),proposal,receipt:findReceipt(next,rawRecord.receiptId),idempotent:true};}catch{/* Revalidate stale saved work and retain its actual rejection. */}}
  const stageNumber=Number(rawRecord.stage),prompt=promptRecordFor(next,promptRecord||{instructionId:rawRecord.promptInstructionId});if(!prompt)throw new Error('The controlling persisted prompt is unavailable.');const rawText=String(rawRecord.completeRawResponse??'');
  let envelope=null,parseError=null;try{envelope=remapBlindAliases(strictParse(rawText,{limits:schema.responseResourceLimitsForPrompt(prompt),responseContract:true}),prompt).envelope;}catch(error){parseError=error;}
  // Reuse only full-value/primitive-guarded digests of this parsed envelope.
  // Other preparation owners keep their ambient scope; no scope crosses an await.
  const envelopeDigestScope=envelope&&rawText.length>=4096?hash.createCanonicalDigestScope(envelope):null;
  const withEnvelopeDigests=callback=>{let result;hash.withCanonicalDigestScope(envelopeDigestScope,()=>{result=callback();});return result;};
  try{return prepareParsedEnvelope();}finally{hash.disposeCanonicalDigestScope(envelopeDigestScope);}
  function prepareParsedEnvelope(){
  if(envelope&&responseMediaClaimsAgree(rawRecord)){const envelopeHash=withEnvelopeDigests(()=>hash.canonicalEnvelopeSha256(envelope)),prior=safe(next.projectData.rawResponses).find(r=>r.rawResponseId!==rawRecord.rawResponseId&&!isRecordedResponseRetry(next,r,rawRecord.rawResponseId)&&sameReturnedFileInput(next,r,rawRecord.files)&&r.canonicalEnvelopeSha256===envelopeHash&&Number(r.stage)===stageNumber&&r.promptInstructionId===(prompt.instructionId||prompt.promptId));if(prior){rawRecord.canonicalEnvelopeSha256=envelopeHash;rawRecord.status='DUPLICATE_RESPONSE';rawRecord.duplicateOfRawResponseId=prior.rawResponseId;rawRecord.receiptId=prior.receiptId||null;rawRecord.validationId=prior.validationId||null;rawRecord.proposalId=prior.proposalId||null;workflow.addHistory(next,'DUPLICATE_RESPONSE_RETURNED',{stage:stageNumber,rawResponseId:rawRecord.rawResponseId,duplicateOfRawResponseId:prior.rawResponseId});return {project:next,rawRecord:prior,validation:prior.validationId?findValidation(next,prior.validationId):null,proposal:prior.proposalId?findProposal(next,prior.proposalId):null,receipt:prior.receiptId?findReceipt(next,prior.receiptId):null,disposition:safe(next.projectData.responseDispositions).find(d=>d.rawResponseId===prior.rawResponseId)||null,duplicate:true};}}
  let validation;if(parseError)validation={valid:false,issues:[issue(parseError.code||'MALFORMED_JSON',parseError.path||'/',safeDiagnosticText(parseError.message))],errorCount:1,warningCount:0,checkedAt:now(),responseSchema:null,responseType:null};else validation=withEnvelopeDigests(()=>validateEnvelope(next,envelope,{stage:stageNumber,promptRecord:prompt,rawSha256:rawRecord.sha256,rawResponseId:rawRecord.rawResponseId,files:rawRecord.files}));const validationPrompt=stagedValidationPrompt(next,rawRecord,prompt);if(validationPrompt?.transportBindingRequired){const reservation=advanceReservationToResponseStaged(next,validationPrompt);if(reservation&&upper(workflow.recordValue(reservation,'STATUS'))==='RESPONSE_STAGED'&&!validation.valid&&!validationAwaitsReturnedFiles(validation))workflow.transitionOperationReservation(reservation,'REJECTED');}if(envelope?.__blindAliasRemap){validation.issues.push(issue('BLIND_ALIAS_REMAPPED','/','Application-issued blind review aliases were remapped to their prompt-bound canonical identities for validation; the exact raw response remains preserved unchanged.','WARNING'));validation.warningCount=validation.issues.filter(item=>item.severity==='WARNING').length;}if(envelope?.__parseNormalization){validation.issues.push(issue('JSON_TYPOGRAPHY_NORMALIZED','/','Typographic JSON delimiter quotes were deterministically normalized for parsing; the exact raw response remains preserved unchanged.','WARNING'));validation.warningCount=validation.issues.filter(item=>item.severity==='WARNING').length;}
  if(envelope&&!rawRecord.canonicalEnvelopeSha256)rawRecord.canonicalEnvelopeSha256=withEnvelopeDigests(()=>hash.canonicalEnvelopeSha256(envelope));
  const validationId=workflow.allocateInfrastructureId(next,'VALIDATION','responseValidations'),validationRecord={validationId,rawResponseId:rawRecord.rawResponseId,jobId:next.job.JOB_ID,stage:stageNumber,promptId:prompt.instructionId||prompt.promptId,promptSha256:prompt.bodySha256||prompt.sha256,createdAt:now(),valid:validation.valid,issues:clone(validation.issues),errorCount:validation.errorCount,warningCount:validation.warningCount,responseSchema:validation.responseSchema,responseType:validation.responseType,status:validation.valid?'VALID':'REJECTED',...(rawRecord.transport?.stagingId&&validationPrompt?{attemptPromptId:validationPrompt.instructionId||validationPrompt.promptId}:{})};
  next.projectData.responseValidations.push(validationRecord);rawRecord.validationId=validationId;rawRecord.status=validation.valid?'VALIDATED_PENDING_REVIEW':'VALIDATION_FAILED';let proposal=null;
  if(validation.valid){
    // The planner allocates identities before validating deferred report semantics.
    // Retain only successful plans; an invalid producer response keeps its raw
    // response and validation, without reserving identities for absent records.
    const planningIdentities={idCounters:clone(next.projectData.idCounters),allocationReceipts:clone(next.projectData.allocationReceipts)};
    try{proposal=withEnvelopeDigests(()=>planProposal(next,envelope,{rawRecord,promptRecord:prompt,validationRecord,expectedProjectRevision:expectedCommittedRevision===null?Number(next.revision||0):Number(expectedCommittedRevision)}));}
    catch(error){
      if(!['INVALID_DEFERRED_EXECUTION_RECEIPT','STALE_DEFERRED_EXECUTION_BINDING','INVALID_DEFERRED_DEFINITION_COMPATIBILITY','INVALID_TEST_IR_BINDING','INVALID_EXPECTED_VARIANCE_BINDING'].includes(error?.code))throw error;
      next.projectData.idCounters=planningIdentities.idCounters;next.projectData.allocationReceipts=planningIdentities.allocationReceipts;
      if(error.code==='INVALID_DEFERRED_DEFINITION_COMPATIBILITY'&&Array.isArray(error.issues))for(const detail of error.issues)validationRecord.issues.push(issue(detail.code,detail.path,detail.message));else validationRecord.issues.push(issue(error.code,error.path||(error.code==='INVALID_TEST_IR_BINDING'?'/records/tests':'/records/regressionExecutions'),error.message));
      validationRecord.valid=false;validationRecord.errorCount=validationRecord.issues.filter(item=>item.severity==='ERROR').length;validationRecord.status='REJECTED';rawRecord.status='VALIDATION_FAILED';
      const reservation=validationPrompt?.transportBindingRequired?operationReservationForPrompt(next,validationPrompt):null;
      if(reservation&&upper(workflow.recordValue(reservation,'STATUS'))==='RESPONSE_STAGED')workflow.transitionOperationReservation(reservation,'REJECTED');
    }
    if(proposal){next.projectData.responseProposals.push(proposal);rawRecord.proposalId=proposal.proposalId;}
  }
  const receipt=createReceipt(next,{stage:stageNumber,promptRecord:prompt,rawRecord,validationRecord,proposal});let responseDisposition=null;if(!validationRecord.valid){responseDisposition=disposition(next,'VALIDATION_FAILED_RESPONSE',{stage:stageNumber,rawResponseId:rawRecord.rawResponseId,promptId:prompt.instructionId||prompt.promptId,validationId,receiptId:receipt.receiptId,details:{issueCodes:validationRecord.issues.map(x=>x.code)}});receipt.rejectedResponseId=responseDisposition.dispositionId;receipt.completionState='VALIDATION_FAILED_RESPONSE';rawRecord.dispositionId=responseDisposition.dispositionId;}
  rawRecord.receiptId=receipt.receiptId;validationRecord.receiptId=receipt.receiptId;if(proposal)proposal.receiptId=receipt.receiptId;workflow.addHistory(next,validationRecord.valid?'RESPONSE_VALIDATED':'RESPONSE_VALIDATION_FAILED',{stage:stageNumber,rawResponseId:rawRecord.rawResponseId,validationId,proposalId:proposal?.proposalId||'NONE',issueCodes:validationRecord.issues.map(item=>item.code)});workflow.recalculate(next);if(proposal)proposal.preconditions.referencedRecordHashes=referencedRecordHashes(next,proposal.envelope);return {project:next,rawRecord,validation:validationRecord,proposal,receipt,disposition:responseDisposition};
  }
}

function prepare(project,options={}){const captured=captureRaw(project,options);return prepareCaptured(captured.project,{rawResponseId:captured.rawRecord.rawResponseId,promptRecord:captured.promptRecord,expectedCommittedRevision:options.expectedProjectRevision??options.expectedCommittedRevision??null});}
function findProposal(project,proposalId){return safe(project?.projectData?.responseProposals).find(item=>item.proposalId===proposalId);}
function proposalAccepted(proposal){return ['ACCEPTED','QUESTIONS_CREATED','BLOCKER_ACCEPTED','EXECUTION_FAILURE_ACCEPTED'].includes(proposal?.status);}
function findReceipt(project,receiptId){return safe(project?.projectData?.outputReceipts).find(item=>item.receiptId===receiptId);}
function findRaw(project,rawResponseId){return safe(project?.projectData?.rawResponses).find(item=>item.rawResponseId===rawResponseId);}
function findValidation(project,validationId){return safe(project?.projectData?.responseValidations).find(item=>item.validationId===validationId);}

function parsePreservedResponse(rawRecord,promptRecord){
 if(!rawRecord||hash.rawResponseSha256(rawRecord.completeRawResponse)!==rawRecord.sha256)throw new Error('Raw response bytes changed.');
 return remapBlindAliases(strictParse(rawRecord.completeRawResponse,{limits:schema.responseResourceLimitsForPrompt(promptRecord),responseContract:true}),promptRecord).envelope;
}
function assertProposalPlan(project,proposal,promptRecord,rawRecord,ownedPlan){
  let envelope;
  try{envelope=parsePreservedResponse(rawRecord,promptRecord);}
  catch(error){throw Object.assign(new Error('The candidate response no longer matches its preserved response file.'),{code:'PROPOSAL_RESPONSE_MISMATCH',cause:error});}
  // Both independently sourced values still pass through the original digest
  // owner. For large responses an exact, native-guarded digest scope can
  // recognize a complete match with the parser- or planner-owned preimage.
  const sameDigest=(basis,left,right,digest)=>{
    if(!ownedPlan||rawRecord.completeRawResponse.length<1048576)return digest(left)===digest(right);
    const scope=hash.createCanonicalDigestScope(basis);
    if(!scope)return digest(left)===digest(right);
    try{return hash.withCanonicalDigestScope(scope,()=>digest(left)===digest(right));}
    finally{hash.disposeCanonicalDigestScope(scope);}
  };
  if(!sameDigest(envelope,envelope,proposal.envelope,hash.canonicalEnvelopeSha256))throw Object.assign(new Error('The candidate envelope changed after its response file was validated.'),{code:'PROPOSAL_RESPONSE_MISMATCH'});
  const expected=planProposal(project,envelope,{rawRecord,promptRecord,validationRecord:findValidation(project,proposal.validationId)||{validationId:proposal.validationId},expectedProjectRevision:proposal.preconditions.projectRevision,allocationPlan:proposal});
  // Planning timestamps and hash wrappers are regenerated. Compare every field,
  // relationship, provenance mapping and application-derived value underneath.
  const records=value=>Object.fromEntries(Object.entries(value||{}).map(([family,items])=>[family,items.map(record=>{const result={...record};for(const key of ['createdAt','updatedAt','sha256','recordSha256','contentSha256'])delete result[key];return result;})]));
  const content=plan=>({stage:plan.stage,responseType:plan.responseType,scope:plan.scope,stageData:plan.proposedStageData,records:records(plan.canonicalRecords),evidence:records({evidence:plan.evidence}).evidence,changes:plan.changes,identities:plan.tempToCanonical,applicationAllocations:plan.applicationAllocations||{},humanAuthorityCandidates:plan.humanAuthorityCandidates,humanInputRequests:plan.humanInputRequests,unresolved:plan.unresolved,warnings:plan.warnings,attachments:plan.attachments});
  const preparedContent=content(proposal),expectedContent=content(expected);
  if(!sameDigest(expectedContent,preparedContent,expectedContent,hash.sha256Value))throw Object.assign(new Error('The proposed changes no longer reproduce the validated response. Validate the retained response again before acceptance.'),{code:'PROPOSAL_PLAN_MISMATCH'});
}

function ensureProposalCurrent(project,proposal,ownedPlan=false){
  if(!proposal)throw new Error('Response proposal does not exist.');if(proposalAccepted(proposal))return {idempotent:true};if(['REJECTED','CORRECTION_REQUESTED'].includes(proposal.status)){const error=new Error(`Response proposal is ${proposal.status} and cannot be accepted.`);error.code='PROPOSAL_NOT_ACCEPTABLE';error.rejectedResponse=safe(project.projectData.rejectedResponses).find(x=>x.proposalId===proposal.proposalId)||null;throw error;}if(proposal.status!=='PENDING_OPERATOR_REVIEW')throw new Error(`Response proposal is ${proposal.status}, not pending review.`);
  const canonical=canonicalEnvelopeState(proposal.envelope,{digest:false});if(!canonical.valid)throw Object.assign(new Error('The retained proposal response is not canonical JSON; revalidate its preserved raw response before acceptance.'),{code:'STALE_PROPOSAL',issues:[canonical.issue]});
  const latest=safe(project.projectData.generatedPrompts).find(record=>(record.instructionId||record.promptId)===proposal.promptId&&!record.invalidatedBy);if(!latest)throw new Error('The exact controlling generated instruction no longer exists or was superseded.');const p=proposal.preconditions||{};const restored=restoredCandidateBinding(project,{proposal});const current={projectRevision:restored?restored.sourceRevision:Number(project.revision||0),promptEngineVersion:currentPromptEngineVersion(proposal.stage,proposal.envelope?.operation||latest.operation),instructionId:latest.instructionId||latest.promptId,bodySha256:latest.bodySha256||latest.sha256,contractSha256:latest.contractSha256,contextSignature:latest.contextSignature,scopeSha256:hash.sha256Value(proposal.envelope.scope||{}),referencedRecordHashes:referencedRecordHashes(project,proposal.envelope)};if(!restored&&Number.isSafeInteger(p.projectRevision)&&p.projectRevision!==current.projectRevision){const reservation=operationReservationForPrompt(project,latest);if(reservation&&workflow.reservationRevisionKeptByActivation(project,reservation,p.projectRevision)&&Number(workflow.recordValue(reservation,'RESERVATION_REVISION'))===p.projectRevision)current.projectRevision=p.projectRevision;}
  for(const key of ['projectRevision','promptEngineVersion','instructionId','bodySha256','contractSha256','contextSignature','scopeSha256'])if(JSON.stringify(p[key])!==JSON.stringify(current[key])){const e=new Error(`The response proposal is stale: ${key} changed.`);e.code='STALE_PROPOSAL';throw e;}if(hash.sha256Value(p.referencedRecordHashes||{})!==hash.sha256Value(current.referencedRecordHashes||{})){const e=new Error('The response proposal is stale because a referenced record changed.');e.code='STALE_PROPOSAL';throw e;}
  // Revalidate the private commit candidate. The validator already excludes
  // this raw response by ID; duplicating the entire project is unnecessary.
  const raw=findRaw(project,proposal.rawResponseId);const validation=validateEnvelope(project,proposal.envelope,{stage:proposal.stage,promptRecord:latest,rawSha256:raw?.sha256||hash.rawResponseSha256(JSON.stringify(proposal.envelope)),rawResponseId:proposal.rawResponseId,files:raw?.files||[]});if(!validation.valid){const e=new Error(`Proposal precommit revalidation failed: ${validation.issues.map(x=>x.code).join(', ')}.`);e.code='STALE_PROPOSAL';e.issues=validation.issues;throw e;}assertProposalPlan(project,proposal,latest,raw,ownedPlan);return {idempotent:false};
}

function commitEvidence(project,proposal){const ids=[];for(const evidence of safe(proposal.evidence)){if(project.projectData.evidenceRecords.some(record=>workflow.recordId(record,'evidenceRecords')===evidence.id))throw new Error(`Evidence ID collision: ${evidence.id}.`);project.projectData.evidenceRecords.push(clone(evidence));ids.push(evidence.id);}return ids;}
function supersedeSemanticReconciliation(project,proposal,changeId){
  const stage=Number(proposal.stage);
  const retire=(record,collection)=>{record.active=false;record.validity='SUPERSEDED';record.supersededBy=changeId;workflow.refreshRecordHashes(record,collection);};
  for(const [collection,fields] of (stage===5?[['applicabilityRecords',['SUBJECT_ID']],['propositionEquivalenceReviews',['PROPOSITION_A_ID','PROPOSITION_B_ID']]]:[])){
    const key=record=>fields.map(field=>String(workflow.recordValue(record,field)||record.relationships?.[field]||'')).sort().join('|'),replaced=new Set(safe(proposal.canonicalRecords[collection]).map(key));
    for(const record of workflow.recordsForCurrentScope(project,collection))if(replaced.has(key(record)))retire(record,collection);
  }
  // The reconciled decisions need a fresh independent review. Prior findings
  // remain intact as historical evidence, including their negative dispositions.
  for(const collection of ['semanticReviews','semanticChallenges'])for(const record of workflow.recordsForCurrentScope(project,collection).filter(r=>Number(r.stage)===stage))retire(record,collection);
}
// The controlling dependency default is conservative (§36.1). Impact is
// derived from existing work and the owning commit policies, before mutation.
function acceptanceImpact(project,proposalId){
  const proposal=findProposal(project,proposalId);
  if(!proposal)throw new Error('Response proposal does not exist.');
  const stage=Number(proposal.stage),operation=proposal.envelope?.operation,scope=proposal.envelope?.scope||{};
  const replaces=[],affected=new Map(),add=(number,kind,id)=>{
    if(!affected.has(number))affected.set(number,{stage:number,work:[]});
    affected.get(number).work.push({kind,id:String(id||'')});
  };
  if(proposal.responseType==='DATA_PROPOSAL'){
    const laneKeys=['iterationId','candidateId','runId','baselineId','productId'];
    const prompt=promptRecordFor(project,{instructionId:proposal.promptId}),correctionTarget=prompt?.contextManifest?.deferredDefinitionCorrectionTarget;
    for(const member of workflow.stageSixNativeInputMembership(project,{tests:safe(proposal.canonicalRecords?.tests),promptRecord:prompt}))replaces.push({kind:'artifact input suite membership',id:member.id});
    if(correctionTarget){const state=workflow.deferredDefinitionCorrectionTargetState(project,correctionTarget,{stage,operation});if(!state.valid)throw Object.assign(new Error(state.reasons.join(' ')),{code:'INVALID_DEFERRED_DEFINITION_CORRECTION_TARGET'});if(safe(proposal.canonicalRecords[correctionTarget.family]).length!==1||Object.entries(proposal.canonicalRecords).some(([family,rows])=>family!==correctionTarget.family&&rows.length))throw Object.assign(new Error('The exact bound correction record set changed.'),{code:'INVALID_DEFERRED_DEFINITION_CORRECTION_SHAPE'});}
    // Calculate exact canonical supersession first. An operation may contain
    // independent partial batches; its name alone is not a replacement target.
    for(const [collection,rows] of Object.entries(proposal.canonicalRecords||{})){
      if(!rows.length)continue;
      const policy=schema.RECORD_SCHEMAS[collection]?.commitPolicy,targets=new Set(rows.map(row=>workflow.scopedObservationIdentity(collection,row,project,proposal.evidence)).filter(Boolean)),deferred=collection==='regressionExecutions'&&Boolean(schema.deferredExecutionFamily(stage,operation));
      for(const record of workflow.records(project,collection,{...(deferred?{}:{stage}),active:true})){
        const exactCorrection=correctionTarget?.family===collection;
        const replaced=exactCorrection?workflow.recordId(record,collection)===correctionTarget.recordId:policy==='REPLACE_CURRENT_STAGE_SET'||policy==='APPEND_SCOPED'&&Number(record.stage)<=stage&&targets.has(workflow.scopedObservationIdentity(collection,record,project));
        if(replaced)replaces.push({kind:collection,id:workflow.recordId(record,collection)});
      }
    }
    if(correctionTarget&&!replaces.some(item=>item.kind===correctionTarget.family&&item.id===correctionTarget.recordId))replaces.push({kind:correctionTarget.family,id:correctionTarget.recordId});
    const replacedComparisons=new Set(replaces.filter(item=>item.kind==='comparisons').map(item=>item.id));
    for(const materiality of workflow.records(project,'materialityReviews').filter(row=>replacedComparisons.has(workflow.recordValue(row,'TARGET_ID')))){
      replaces.push({kind:'materialityReviews',id:workflow.recordId(materiality,'materialityReviews')});
      const review=workflow.records(project,'semanticReviews').find(row=>workflow.recordId(row,'semanticReviews')===workflow.recordValue(materiality,'REVIEW_ID'));
      if(review)replaces.push({kind:'semanticReviews',id:workflow.recordId(review,'semanticReviews')});
    }
    const replacedIds=new Set(replaces.map(item=>item.id)),newFields=new Set(Object.keys(proposal.proposedStageData||{}));
    for(const change of workflow.acceptedChanges(project,stage)){
      const entries=workflow.acceptedChangeRecordEntries(project,change),current=entries.filter(item=>workflow.isActiveRecord(item.record));
      const sameLane=change.operation===operation&&laneKeys.every(key=>String(change.scope?.[key]??'')===String(scope[key]??''));
      const fields=safe(change.stageFields),fieldsReplaced=fields.every(key=>sameLane&&newFields.has(key));
      const recordsReplaced=current.length>0&&current.every(item=>replacedIds.has(workflow.recordId(item.record,item.collection)));
      // Legacy scalar-only accepted responses retain their prior operation
      // semantics; canonical batches retire only after their last contribution.
      if(fieldsReplaced&&(recordsReplaced||!entries.length&&sameLane))replaces.push({kind:'accepted response',id:change.changeId});
    }
    for(const work of workflow.scopedObservationDependents(project,{stage,operation,scope,collections:Object.entries(proposal.canonicalRecords||{}).filter(([,rows])=>rows.length).map(([collection])=>collection)}))add(stage,work.kind,work.id);
    for(const item of workflow.downstreamWorkImpact(project,stage))for(const work of item.work)add(item.stage,work.kind,work.id);
  }
  const effect={jobId:String(project.job.JOB_ID),projectRevision:Number(project.revision||0),historyActivationId:project.historyActivationId||null,proposalId,stage,operation,proposalSha256:hash.sha256Value(proposal),replaces,affected:[...affected.values()].sort((a,b)=>a.stage-b.stage)};
  return {...effect,requiresConfirmation:Boolean(replaces.length||affected.size),confirmationKey:hash.sha256Value(effect)};
}
function assertAcceptanceConfirmation(project,proposalId,confirmation){
  const impact=acceptanceImpact(project,proposalId);
  if(impact.requiresConfirmation&&confirmation?.confirmationKey!==impact.confirmationKey){
    const error=new Error(confirmation?'The replacement or affected work changed. Review the updated impact before accepting.':'Review the replacement and affected work before accepting.');
    error.code=confirmation?'STALE_REPLACEMENT_CONFIRMATION':'REPLACEMENT_CONFIRMATION_REQUIRED';error.impact=impact;throw error;
  }
  return impact;
}

// Reuse only authority already supplied for this exact current prompt target.
// Conversation claims and equal values alone never establish human authority.
function classifyHumanAuthorityCandidates(project,proposal){
  const candidates=safe(proposal?.humanAuthorityCandidates);if(!candidates.length)return [];
  if(!candidates.some(candidate=>candidate?.authorityClass==='HUMAN'))return candidates.map(candidate=>({candidate,answer:null}));
  const prompt=promptRecordFor(project,{instructionId:proposal?.promptId});
  if(!prompt||prompt.invalidatedBy||!samePromptTarget(prompt,proposal?.envelope))return candidates.map(candidate=>({candidate,answer:null}));
  const exact=(a,b)=>hash.stableStringify(a)===hash.stableStringify(b);
  const authorized=safe(prompt.contextManifest?.answeredHumanClarifications);
  const currentInput=safe(project.projectData?.inputVersions).find(row=>row.version===project.job?.CURRENT_INPUT_VERSION);
  const rawClarifications=currentInput&&currentInput.sha256===hash.sha256Value(currentInput.payload)?safe(currentInput.payload?.clarifications):[];
  // This verified basis and source map live only inside this synchronous pass.
  const acceptedSources=new Map();
  return candidates.map(candidate=>{
  if(candidate?.authorityClass!=='HUMAN')return {candidate,answer:null};
  const sameSubject=row=>row?.question===candidate.label&&exact(row.answer,candidate.value)&&samePromptTarget(row,proposal.envelope)&&exact(safe(row.affectedStageFields),safe(candidate.affectedStageFields))&&exact(safe(row.affectedRecords),safe(candidate.affectedRecords));
  const matches=safe(project.projectData?.humanInputAnswers).filter(answer=>!answer.invalidatedBy&&answer.jobId===project.job.JOB_ID&&answer.authority==='User Job Input'&&sameSubject(answer)&&authorized.some(row=>row.answerId===answer.answerId&&row.requestId===answer.requestId&&row.inputVersion===answer.inputVersion)).filter(answer=>{
    const request=safe(project.projectData.humanInputRequests).find(row=>!row.invalidatedBy&&row.requestId===answer.requestId&&row.answerId===answer.answerId&&upper(row.status)==='ANSWERED'&&row.question===answer.question&&samePromptTarget(row,answer)&&exact(safe(row.affectedStageFields),safe(answer.affectedStageFields))&&exact(safe(row.affectedRecords),safe(answer.affectedRecords)));
    if(request&&rawClarifications.some(row=>row.answerId===answer.answerId&&row.requestId===answer.requestId&&sameSubject(row))&&safe(project.projectData.userEntered?.clarifications).some(row=>row.answerId===answer.answerId&&row.requestId===answer.requestId&&sameSubject(row)))return true;
    return safe(project.projectData.humanAuthorityConfirmations).some(confirmation=>!confirmation.invalidatedBy&&confirmation.status==='CONFIRMED_EXACT'&&confirmation.authorityClass==='HUMAN'&&confirmation.resultingRecordId===answer.answerId&&confirmation.label===answer.question&&exact(confirmation.reportedValue,answer.answer)&&exact(confirmation.confirmedValue,answer.answer)&&safe(project.projectData.acceptedChanges).some(change=>change.status==='COMMITTED'&&change.proposalId===confirmation.proposalId&&change.rawResponseId===confirmation.rawResponseId&&safe(change.humanAuthorityConfirmationIds).includes(confirmation.confirmationId))&&(()=>{const prior=findProposal(project,confirmation.proposalId),sourceRaw=findRaw(project,confirmation.rawResponseId),sourcePrompt=promptRecordFor(project,{instructionId:confirmation.promptId});if(!prior||prior.status!=='ACCEPTED'||prior.rawResponseId!==confirmation.rawResponseId||!sourceRaw||!sourcePrompt)return false;try{const key=JSON.stringify([confirmation.rawResponseId,confirmation.promptId]);if(!acceptedSources.has(key)){let verified=null;try{verified=parsePreservedResponse(sourceRaw,sourcePrompt);}catch{}acceptedSources.set(key,verified);}const original=acceptedSources.get(key);if(!original)return false;const reported=safe(original.humanAuthorityCandidates).filter(row=>row.temporaryKey===confirmation.candidateTemporaryKey);return reported.length===1&&reported[0].authorityClass==='HUMAN'&&reported[0].label===answer.question&&exact(reported[0].value,answer.answer)&&samePromptTarget(original,answer)&&exact(safe(reported[0].affectedStageFields),safe(answer.affectedStageFields))&&exact(safe(reported[0].affectedRecords),safe(answer.affectedRecords))&&reported[0].externalResponsePointer===confirmation.externalResponsePointer&&reported[0].claimedConversationBasis===confirmation.claimedConversationBasis;}catch{return false;}})());
  });
  return {candidate,answer:matches[0]||null};
  });
}
function existingHumanAuthorityAnswer(project,proposal,candidate){
  return classifyHumanAuthorityCandidates(project,{...proposal,humanAuthorityCandidates:[candidate]})[0]?.answer||null;
}

function commit(project,proposalId,{operator='HUMAN_OPERATOR',reviewNote='Accepted after operator review.',humanAuthorityConfirmations=null,replacementConfirmation=null}={}){
  // Keep rollback isolation without materializing a project-sized JSON string.
  const owned={native:false},next=cloneProject(project,owned);workflow.ensureShape(next);const proposal=findProposal(next,proposalId);if(!proposal)throw new Error('Response proposal does not exist.');if(proposalAccepted(proposal)){const existing=safe(next.projectData.responseDispositions).find(d=>d.proposalId===proposalId);return {project:next,acceptedChange:existing?.acceptedChangeId?safe(next.projectData.acceptedChanges).find(c=>c.changeId===existing.acceptedChangeId):null,disposition:existing,manifest:existing?.manifestId?safe(next.projectData.extractionManifests).find(m=>m.manifestId===existing.manifestId):null,receipt:findReceipt(next,proposal.receiptId),idempotent:true};}
  ensureProposalCurrent(next,proposal,owned.native);
  const impact=assertAcceptanceConfirmation(next,proposalId,replacementConfirmation);const validation=findValidation(next,proposal.validationId);if(!validation?.valid)throw new Error('Only a fully valid response proposal can be committed.');const stage=Number(proposal.stage),stamp=now(),receipt=findReceipt(next,proposal.receiptId),raw=findRaw(next,proposal.rawResponseId);
  if(stage===21&&safe(raw?.files).some(file=>file.attachmentSlotId))workflow.assertOperationScope(next,stage,proposal.envelope.operation,proposal.envelope.scope);
  // Promote verified returned-byte metadata only inside the accepted transaction.
  promoteVerifiedReturnedArtifacts(next,{stage,rawRecord:raw,scope:proposal.envelope?.scope||{}});
  const authorityCandidates=safe(proposal.humanAuthorityCandidates);const authorityConfirmationIds=[];
  const authorityClassification=classifyHumanAuthorityCandidates(next,proposal),existingAnswers=new Map(authorityClassification.map(({candidate,answer})=>[candidate,answer])),newAuthorityCandidates=authorityClassification.filter(row=>!row.answer).map(row=>row.candidate);
  if(authorityCandidates.length){const confirmations=object(humanAuthorityConfirmations)?humanAuthorityConfirmations:null;if(newAuthorityCandidates.length&&!confirmations){const error=new Error('Confirm or correct every human answer reported from the external conversation before accepting this response.');error.code='HUMAN_AUTHORITY_CONFIRMATION_REQUIRED';throw error;}for(const candidate of authorityCandidates){const existing=existingAnswers.get(candidate);if(existing&&(!confirmations||!Object.hasOwn(confirmations,candidate.temporaryKey)))continue;if(!Object.hasOwn(confirmations,candidate.temporaryKey)){const error=new Error(`Human-authority candidate ${candidate.temporaryKey} has not been confirmed.`);error.code='HUMAN_AUTHORITY_CONFIRMATION_REQUIRED';error.candidateKey=candidate.temporaryKey;throw error;}const supplied=confirmations[candidate.temporaryKey],submitted=object(supplied)&&Object.hasOwn(supplied,'value')?supplied.value:supplied;if(hash.stableStringify(submitted)!==hash.stableStringify(candidate.value)){const error=new Error(`Correction to ${candidate.label||candidate.temporaryKey} changes human authority and requires a replacement prompt before this proposal can be accepted.`);error.code='HUMAN_AUTHORITY_CORRECTION_REQUIRES_REPLACEMENT';error.candidateKey=candidate.temporaryKey;error.correctedValue=clone(submitted);throw error;}}}
  if(proposal.responseType!=='DATA_PROPOSAL'){const evidenceIds=commitEvidence(next,proposal);let type,status,details={evidenceIds};if(proposal.responseType==='HUMAN_INPUT_REQUIRED'){type='ACCEPTED_HUMAN_QUESTION_SET';status='QUESTIONS_CREATED';retainHumanInputRequests(next,proposal,stage,evidenceIds,stamp);}else if(proposal.responseType==='BLOCKED'){type='ACCEPTED_BLOCKER_EVENT';status='BLOCKER_ACCEPTED';const blockerIds=[];for(const item of proposal.unresolved.filter(x=>x.blocking!==false)){const id=workflow.allocateId(next,'blockers');const fields={BLOCKER_ID:id,MISSING_ITEM_TYPE:item.kind,MISSING_FACT_INPUT_AUTHORITY_EVIDENCE_CAPABILITY_DECISION_RULE:item.description,AFFECTED_REQUIREMENTS:hash.stableStringify(item.affectedRecords||[]),AFFECTED_TESTS:'NONE',AFFECTED_ARTIFACTS:hash.stableStringify(item.affectedStageFields||[]),WHY_WORK_CANNOT_CONTINUE:item.whyBlocking,ATTEMPTED_RESOLUTIONS:'NONE',DOWNSTREAM_WORK_STOPPED:`STAGE ${String(stage).padStart(2,'0')}`,OWNER:'UNASSIGNED',STATUS:'OPEN',RESOLUTION_EVIDENCE:evidenceIds.length?hash.stableStringify(evidenceIds):'NONE',CLOSURE:'OPEN',REEVALUATION:'REQUIRED',REQUIRED_REVALIDATION:'REQUIRED'};const blocker={id,stage,active:true,fields,...fields,evidenceRefs:clone(evidenceIds),source:'APPLICATION_DISPOSITION',rawResponseId:proposal.rawResponseId};blocker.contentSha256=hash.contentRecordSha256(blocker,'BLOCKER_ID');blocker.recordSha256=hash.recordSha256(blocker);blocker.sha256=blocker.recordSha256;next.projectData.blockers.push(blocker);blockerIds.push(id);}details.blockerIds=blockerIds;}else{type='ACCEPTED_EXECUTION_FAILURE';status='EXECUTION_FAILURE_ACCEPTED';const failureId=workflow.allocateInfrastructureId(next,'EXECUTION-FAILURE','executionFailures');next.projectData.executionFailures.push({failureId,stage,jobId:next.job.JOB_ID,rawResponseId:proposal.rawResponseId,promptId:proposal.promptId,operation:proposal.envelope.operation,scope:clone(proposal.envelope.scope||{}),status:'OPEN',unresolved:clone(proposal.unresolved),warnings:clone(proposal.warnings),evidenceIds:clone(evidenceIds),createdAt:stamp});details.failureId=failureId;}const d=disposition(next,type,{stage,rawResponseId:proposal.rawResponseId,promptId:proposal.promptId,validationId:proposal.validationId,proposalId,receiptId:proposal.receiptId,details});proposal.status=status;proposal.reviewedAt=stamp;proposal.reviewedBy=operator;proposal.reviewNote=reviewNote;validation.status=type;if(raw){raw.status=type;raw.dispositionId=d.dispositionId;}next.stages[stage].acceptedControlEventIds.push(d.dispositionId);if(receipt){receipt.acceptedCanonicalChangeId='NONE';receipt.completionState=type;receipt.evidenceIds=clone(evidenceIds);receipt.nextRequiredVerificationStage=type==='ACCEPTED_HUMAN_QUESTION_SET'?`STAGE ${String(stage).padStart(2,'0')} HUMAN INPUT`:`STAGE ${String(stage).padStart(2,'0')} BLOCKED`;}if(proposal.transportBindingRequired||proposal.envelope?.operationReservationId)finishReservation(next,promptRecordFor(next,{instructionId:proposal.promptId}),'ACCEPTED');workflow.recalculate(next);return {project:next,acceptedChange:null,manifest:null,disposition:d,receipt,idempotent:false};}
  const priorCommitted=workflow.acceptedChanges(next,stage).length>0;const changeId=workflow.allocateInfrastructureId(next,'ACCEPTED-CHANGE','acceptedChanges');
  // Apply the exact record set that was shown and bound into confirmation.
  // Old fields, evidence and raw responses remain available in saved history.
  for(const item of impact.replaces){if(!schema.RECORD_SCHEMAS[item.kind])continue;const record=next.projectData[item.kind].find(row=>workflow.recordId(row,item.kind)===item.id);if(record){record.active=false;record.validity='SUPERSEDED';record.supersededBy=changeId;workflow.refreshRecordHashes(record,item.kind);}}
  if(priorCommitted&&proposal.envelope.operation===schema.SEMANTIC_STAGE_OPERATIONS[stage]?.reconcileOperation)supersedeSemanticReconciliation(next,proposal,changeId);
  workflow.invalidateScopedObservationDependents(next,stage,impact.affected.find(item=>Number(item.stage)===stage)?.work||[],changeId);
  if(impact.affected.length)workflow.invalidateDownstream(next,stage,changeId,'Accepted canonical response revised upstream work.',{correctionIterationId:proposal.envelope?.scope?.iterationId||null});
  const replacedChanges=new Set(impact.replaces.filter(item=>item.kind==='accepted response').map(item=>item.id));
  for(const prior of next.projectData.acceptedChanges.filter(row=>replacedChanges.has(row.changeId))){prior.invalidatedBy=changeId;prior.supersededBy=changeId;/* The superseded response's unanswered optional questions close with it. */workflow.closeOptionalHumanRequests(next,stage,changeId,request=>request.rawResponseId===prior.rawResponseId);}
  if(impact.replaces.length){
    for(const confirmation of safe(next.projectData.stageConfirmations).filter(row=>Number(row.stage)===stage&&!row.invalidatedBy)){confirmation.invalidatedBy=changeId;}
    next.stages[stage].acceptedDataChangeIds=safe(next.stages[stage].acceptedDataChangeIds).filter(id=>!replacedChanges.has(id));
  }

  for(const candidate of newAuthorityCandidates){const confirmationId=workflow.allocateInfrastructureId(next,'HUMAN-AUTHORITY-CONFIRMATION','humanAuthorityConfirmations'),confirmedAt=now();let resultingRecordId=null;if(candidate.authorityClass==='HUMAN_DECISION'){const decision=workflow.recordRegisteredHumanDecision(next,{stage,purpose:String(candidate.decisionPurpose).toUpperCase(),targetFamily:candidate.targetFamily,targetId:candidate.targetId,value:clone(candidate.value),operatorLabel:operator,identityAssurance:'SELF_ASSERTED'});resultingRecordId=workflow.recordId(decision,'humanDecisions');}else{const answerId=workflow.allocateInfrastructureId(next,'HUMAN-INPUT-ANSWER','humanInputAnswers');next.projectData.humanInputAnswers.push({answerId,requestId:'EXTERNAL_CONVERSATION',jobId:next.job.JOB_ID,stage,operation:proposal.envelope.operation,scope:clone(proposal.envelope.scope||{}),question:candidate.label,answer:clone(candidate.value),answerType:'EXTERNAL_CONVERSATION_VALUE',operatorLabel:operator,identityAssurance:'SELF_ASSERTED',affectedStageFields:clone(candidate.affectedStageFields||[]),affectedRecords:clone(candidate.affectedRecords||[]),answeredAt:confirmedAt,authority:'User Job Input',inputVersion:next.job.CURRENT_INPUT_VERSION,externalResponsePointer:candidate.externalResponsePointer,claimedConversationBasis:candidate.claimedConversationBasis});resultingRecordId=answerId;}next.projectData.humanAuthorityConfirmations.push({confirmationId,jobId:next.job.JOB_ID,stage,proposalId,rawResponseId:proposal.rawResponseId,promptId:proposal.promptId,candidateTemporaryKey:candidate.temporaryKey,label:candidate.label,reportedValue:clone(candidate.value),confirmedValue:clone(candidate.value),authorityClass:candidate.authorityClass,externalResponsePointer:candidate.externalResponsePointer,claimedConversationBasis:candidate.claimedConversationBasis,operatorLabel:operator,identityAssurance:'SELF_ASSERTED',resultingRecordId,confirmedAt,status:'CONFIRMED_EXACT'});authorityConfirmationIds.push(confirmationId);}
  const committedRecordIds=commitEvidence(next,proposal),reservedTargetSnapshots=[];/* An optional question carried by an accepted data response is retained like any other accepted question; it blocks nothing. */retainHumanInputRequests(next,proposal,stage,committedRecordIds,stamp);
  for(const [collection,list] of Object.entries(proposal.canonicalRecords)){const policy=schema.RECORD_SCHEMAS[collection]?.commitPolicy;for(const canonical of list){if(policy==='APPLICATION_DERIVED')throw new Error(`External responses cannot commit application-derived collection ${collection}.`);if(canonical.updateTargetId){const target=next.projectData[collection].find(r=>workflow.recordId(r,collection)===canonical.id&&workflow.isActiveRecord(r));if(!target)throw new Error(`Reserved target disappeared: ${canonical.id}.`);reservedTargetSnapshots.push({collection,id:canonical.id,record:clone(target)});target.fields={...(target.fields||{}),...clone(canonical.fields)};Object.assign(target,target.fields);target.relationships={...(target.relationships||{}),...clone(canonical.relationships||{})};target.evidenceRefs=[...new Set([...(target.evidenceRefs||[]),...(canonical.evidenceRefs||[])])];target.status='COMPLETED';target.completionState='COMPLETED';target.updatedAt=stamp;if(collection==='products'){target.fields.STATUS='COMPLETED';target.STATUS='COMPLETED';next.job.CURRENT_PRODUCT_ID=canonical.id;next.job.CURRENT_PRODUCT_VERSION=workflow.recordValue(target,'PRODUCT_VERSION');}workflow.refreshRecordHashes(target,collection);committedRecordIds.push(canonical.id);continue;}if(next.projectData[collection].some(record=>workflow.recordId(record,collection)===canonical.id))throw new Error(`Canonical ID collision: ${canonical.id}.`);const duplicate=next.projectData[collection].find(record=>record.contentSha256===canonical.contentSha256&&workflow.isActiveRecord(record));if(duplicate)throw new Error(`Canonical duplicate detected: ${collection} proposal duplicates ${workflow.recordId(duplicate,collection)}.`);next.projectData[collection].push(clone(canonical));committedRecordIds.push(canonical.id);}}
  for(const failure of safe(next.projectData.executionFailures).filter(x=>Number(x.stage)===stage&&!x.resolvedBy&&!x.invalidatedBy)){const scalar=x=>String(x??'');const sameTarget=String(failure.operation||'COMPLETE')===String(proposal.envelope.operation||'COMPLETE')&&['iterationId','candidateId','runId','contextId','baselineId','productId'].every(key=>scalar(failure.scope?.[key])===scalar(proposal.envelope.scope?.[key])||key==='contextId'&&workflow.replacementContextMatches(next,{stage,operation:proposal.envelope.operation,priorScope:failure.scope,currentScope:proposal.envelope.scope}));if(sameTarget){failure.status='RESOLVED';failure.resolvedBy=changeId;failure.resolvedAt=now();}}const scalar=x=>String(x??'');for(const blocker of workflow.records(next,'blockers',{stage,active:true})){const origin=safe(next.projectData.responseProposals).find(item=>item.rawResponseId===blocker.rawResponseId&&item.responseType==='BLOCKED');if(!origin)continue;const sameTarget=String(origin.envelope?.operation||'COMPLETE')===String(proposal.envelope.operation||'COMPLETE')&&['iterationId','candidateId','runId','contextId','baselineId','productId'].every(key=>scalar(origin.envelope?.scope?.[key])===scalar(proposal.envelope.scope?.[key])||key==='contextId'&&workflow.replacementContextMatches(next,{stage,operation:proposal.envelope.operation,priorScope:origin.envelope?.scope,currentScope:proposal.envelope.scope}));if(!sameTarget)continue;blocker.fields={...(blocker.fields||{}),STATUS:'RESOLVED',RESOLUTION_EVIDENCE:changeId,CLOSURE:'RESOLVED BY ACCEPTED REPLACEMENT',REEVALUATION:'COMPLETE',REQUIRED_REVALIDATION:'COMPLETE'};Object.assign(blocker,blocker.fields);blocker.updatedAt=now();workflow.refreshRecordHashes(blocker,'blockers');}const state=next.stages[stage];state.agentData={...state.agentData,...clone(proposal.proposedStageData)};state.acceptedData=state.agentData;state.acceptedResponseIds.push(proposal.rawResponseId);if(stage===1)for(const name of schema.AGENT_JOB_FIELDS)if(Object.hasOwn(proposal.proposedStageData,name))next.job[name]=clone(proposal.proposedStageData[name]);
  const history=workflow.addHistory(next,'CANONICAL_RESPONSE_COMMITTED',{stage,rawResponseId:proposal.rawResponseId,proposalId,changeId,canonicalRecordIds:committedRecordIds});const acceptedChange={changeId,rawResponseId:proposal.rawResponseId,proposalId:proposal.proposalId,validationId:proposal.validationId,jobId:next.job.JOB_ID,stage,responseType:'DATA_PROPOSAL',operatorLabel:operator,identityAssurance:'SELF_ASSERTED',reviewNote,committedAt:history.deviceTimestamp,eventSequence:history.eventSequence,deviceTimestamp:history.deviceTimestamp,status:'COMMITTED',canonicalRecordIds:committedRecordIds,stageFields:Object.keys(proposal.proposedStageData),promptId:proposal.promptId,bodySha256:proposal.bodySha256||proposal.promptSha256,contractSha256:proposal.contractSha256,contextSignature:proposal.contextSignature,canonicalEnvelopeSha256:proposal.canonicalEnvelopeSha256,operation:proposal.envelope?.operation||null,scope:clone(proposal.envelope?.scope||proposal.scope||{}),reservedTargetSnapshots,humanAuthorityConfirmationIds:clone(authorityConfirmationIds)};/* Specifications 6.5A and 8.4: the triggers the application observes for an independent omission challenge are recorded on the accepted author change. */const omissionChallengeTriggers=workflow.omissionChallengeTriggers(next,stage,acceptedChange.operation,acceptedChange.scope);if(omissionChallengeTriggers.length)acceptedChange.omissionChallengeTriggers=omissionChallengeTriggers;next.projectData.acceptedChanges.push(acceptedChange);state.acceptedDataChangeIds.push(changeId);proposal.status='ACCEPTED';proposal.acceptedChangeId=changeId;proposal.reviewedAt=acceptedChange.committedAt;proposal.reviewedBy=operator;proposal.reviewNote=reviewNote;validation.status='ACCEPTED_DATA_CHANGE';if(raw){raw.status='ACCEPTED_DATA_CHANGE';raw.acceptedChangeId=changeId;}
  const manifestId=workflow.allocateInfrastructureId(next,'EXTRACTION-MANIFEST','extractionManifests');const manifest={manifestId,rawResponseId:proposal.rawResponseId,promptIdentity:{instructionId:proposal.promptId,bodySha256:proposal.bodySha256||proposal.promptSha256,contractSha256:proposal.contractSha256,contextSignature:proposal.contextSignature},contextSignature:proposal.contextSignature,jobId:next.job.JOB_ID,stage,responseSchemaVersion:proposal.responseSchemaVersion,acceptedChangeId:changeId,projectRevision:Number(next.revision||0),commitSequence:history.eventSequence,commitTimestamp:history.deviceTimestamp,entries:proposal.changes.map(entry=>({...clone(entry),rawResponseId:proposal.rawResponseId,promptIdentity:{instructionId:proposal.promptId,bodySha256:proposal.bodySha256||proposal.promptSha256,contractSha256:proposal.contractSha256,contextSignature:proposal.contextSignature},contextSignature:proposal.contextSignature,validationRuleIds:['SCHEMA','IDENTITY','OWNERSHIP','STAGE_SCOPE','VALUE_TYPE','RELATIONSHIP','EVIDENCE','DUPLICATE','PRECONDITION'],validationResults:['SATISFIED'],projectRevision:Number(next.revision||0),commitSequence:history.eventSequence,commitTimestamp:history.deviceTimestamp}))};next.projectData.extractionManifests.push(manifest);acceptedChange.extractionManifestId=manifestId;const d=disposition(next,'ACCEPTED_DATA_CHANGE',{stage,rawResponseId:proposal.rawResponseId,promptId:proposal.promptId,validationId:proposal.validationId,proposalId,receiptId:proposal.receiptId,details:{acceptedChangeId:changeId,manifestId}});if(receipt){receipt.acceptedCanonicalChangeId=changeId;receipt.extractionManifestId=manifestId;receipt.completionState='ACCEPTED_DATA_CHANGE';receipt.nextRequiredVerificationStage=`STAGE ${String(stage).padStart(2,'0')} GATE RECALCULATION`;}finishReservation(next,promptRecordFor(next,{instructionId:proposal.promptId}),'ACCEPTED');if(!schema.SEMANTIC_STAGE_OPERATIONS[stage]?.reviewOperations.includes(proposal.envelope.operation))workflow.registerStageVersion(next,stage,changeId);workflow.recalculate(next);return {project:next,acceptedChange,manifest,disposition:d,receipt,idempotent:false};
}

// A retained proposal can still be reviewed or rejected after an upstream
// gate closes. Canonical data acceptance requires current entry permission,
// including when a readiness lease expires while review is already open.
function proposalAcceptanceBlock(project,proposal){
 if(proposal?.responseType!=='DATA_PROPOSAL'||proposalAccepted(proposal))return null;
 const stage=Number(proposal.stage),entry=workflow.stageEntryState(project,stage);
 if(!entry.allowed)return entry;
 if(stage>2){
  const contracts=workflow.recordsForCurrentScope(project,'sourceSearchContracts').filter(row=>Number(row.stage)===2);
  if(contracts.length!==1||!workflow.sourceSearchCapabilityState(project,contracts[0]).complete)return {upstreamStage:2,reason:'Stage 02 requires current source-search capability evidence before this proposal can be saved.'};
 }
 // Stage 06 also relies on time-limited evidence for mandatory external tests.
 // Only a test lease outside its time window can require a fresh projection.
 if(stage>6){
  const time=Date.parse(now());
  const expired=workflow.recordsForCurrentScope(project,'environmentManifests').some(row=>{
   const report=workflow.recordValue(row,'EXTERNAL_CLAIMS');
   return report?.request?.testId&&!(Date.parse(report.observedAt)<=time&&time<Date.parse(report.validUntil));
  });
  if(expired){
   const current=workflow.selectFreshProjectionComparison(project,p=>workflow.stageEntryState(p,stage));
   if(!current.allowed)return current;
  }
 }
 return null;
}
function assertAcceptanceStageEntry(project,proposal){
 const block=proposalAcceptanceBlock(project,proposal);
 if(block)throw Object.assign(new Error(block.reason),{code:'UPSTREAM_STAGE_INCOMPLETE',upstreamStage:block.upstreamStage});
}
// Preparing a candidate never changes the active project. Persistence requires
// confirmation of the complete candidate effect and rechecks the source below.
function prepareAcceptanceCandidate(project,proposalId,options={}){
 const proposal=findProposal(project,proposalId),impact=acceptanceImpact(project,proposalId);
 assertAcceptanceStageEntry(project,proposal);
 const result=commit(project,proposalId,{...options,replacementConfirmation:impact});
 const pointerIssues=workflow.jobPointerIntegrityIssues(result.project,{prior:project});if(pointerIssues.length)throw Object.assign(new Error('The projected response has invalid application identities: '+pointerIssues.join(' | ')),{code:'PROJECT_INTEGRITY_FAILED',issues:pointerIssues});
 return {...result,acceptance:{proposalId,proposalSha256:impact.proposalSha256,rawResponseId:proposal.rawResponseId,stage:Number(proposal.stage),impact:clone(impact)}};
}
function validateAcceptanceCandidate(project,candidate,acceptance){
 const proposal=findProposal(project,acceptance?.proposalId);
 if(!proposal||hash.sha256Value(proposal)!==acceptance.proposalSha256)throw Object.assign(new Error('The response changed. Review the current candidate again.'),{code:'STALE_PROPOSAL'});
 ensureProposalCurrent(project,proposal);
 assertAcceptanceStageEntry(project,proposal);
 const accepted=findProposal(candidate,proposal.proposalId);
 if(candidate.job?.JOB_ID!==project.job?.JOB_ID||!accepted||!proposalAccepted(accepted)||accepted.rawResponseId!==proposal.rawResponseId)throw Object.assign(new Error('The acceptance candidate does not match the current response.'),{code:'STALE_PROPOSAL'});
 return true;
}

// Called on an owned transaction candidate, after gate derivation and before
// persistence. Recording stage work and saving its follow-up are one transaction.
function coreStagePrerequisiteMissing(project,stage){return !workflow.stageEntryState(project,stage).allowed;}
function prepareStageContinuation(project,{stage,owningTabInstance='APPLICATION',preview=false}={}){
  const number=Number(stage),action=workflow.operationalNextAction(project,number);
  if(project.stages?.[number]?.gate?.complete){const prompt=safe(project.projectData.generatedPrompts).filter(record=>Number(record.stage)===number&&!record.invalidatedBy&&globalThis.closedLoopPromptEngine.promptTransportBinding(project,number,record.operation,record.instructionId,record.scope)).at(-1);return prompt?{prompt,created:false}:null;}
  if(coreStagePrerequisiteMissing(project,number)||!['EXTERNAL_AGENT_TOOL','AI_REVIEW','SELECT_RESPONSE_JSON_FILE','CONTINUE_AGENT_CONVERSATION'].includes(action?.actionType)||workflow.unresolvedHumanRequests(project,number).length)return null;
  const latest=safe(project.projectData.rawResponses).filter(r=>Number(r.stage)===number&&!r.invalidatedBy&&r.promptInstructionId&&safe(project.projectData.generatedPrompts).some(pr=>Number(pr.stage)===number&&(pr.instructionId||pr.promptId)===r.promptInstructionId)).at(-1),operation=String(action.operation||latest?.operation||schema.STAGE_CONTRACTS[number]?.operations[0]||''),promptEngine=globalThis.closedLoopPromptEngine;
  if(schema.STAGE_OPERATION_REGISTRY[`${number}:${operation}`]?.executorClass!=='EXTERNAL_AGENT'||(!action.newPromptRequired&&!latest))return null;
  if(safe(project.projectData.responseProposals).some(p=>Number(p.stage)===number&&p.status==='PENDING_OPERATOR_REVIEW'&&!p.invalidatedBy))return null;
  const options=promptEngine.deferredDefinitionCorrectionPromptOptions(project,number,{operation}),prepared=workflow.preparePromptContext(project,number,options,{preview:true}),scope=promptEngine.scopeFor(number,prepared.project,prepared.options.scope,operation),contractSha256=hash.sha256Value(promptEngine.responseContractDescriptor(number,operation,{comparisonMaterialityBinding:prepared.options.comparisonMaterialityBinding||null}));
  const active=safe(project.projectData.generatedPrompts).filter(p=>Number(p.stage)===number&&p.operation===operation&&!p.invalidatedBy&&(!scope.runId||String(p.scope?.runId||'')===String(scope.runId))).filter(p=>{const reservation=operationReservationForPrompt(project,p);return reservation&&!reservation.invalidatedBy&&['RESERVED','EXPORTED','ORPHANED','RESUMED','RESPONSE_STAGED'].includes(upper(workflow.recordValue(reservation,'STATUS')));});
  const current=active.find(p=>hash.sha256Value(p.contextManifest?.comparisonMaterialityBinding||null)===hash.sha256Value(prepared.options.comparisonMaterialityBinding||null)&&hash.sha256Value(p.contextManifest?.deferredDefinitionCorrectionTarget||null)===hash.sha256Value(options.deferredDefinitionCorrectionTarget||null)&&p.promptEngineVersion===(promptEngine.versionFor?.(number,operation)||promptEngine.version)&&p.contractSha256===contractSha256&&(!(schema.SEMANTIC_STAGE_OPERATIONS[number]?.authorOperations.includes(operation)||schema.SEMANTIC_STAGE_OPERATIONS[number]?.reviewOperations.includes(operation))||p.contextManifest?.semanticReviewBinding?.bindingStatus==='BOUND'||p.contextManifest?.comparisonMaterialityBinding?.bindingStatus==='BOUND')&&Object.keys(scope).filter(k=>k!=='projectRevision').every(k=>String(p.scope?.[k]??'')===String(scope[k]??'')));
  if(current)return {prompt:current,created:false};
  if(preview)return {prompt:null,created:false,needed:true,operation};
  for(const prior of active){const reservation=operationReservationForPrompt(project,prior);workflow.transitionOperationReservation(reservation,'SUPERSEDED');prior.invalidatedBy=workflow.addHistory(project,'STALE_CONTINUATION_INSTRUCTION_REPLACED',{stage:number,operation,promptId:prior.instructionId,reason:'The saved instruction no longer matches the current response contract or scope.'}).eventId;}
  const prompt=promptEngine.reserveAndBuildPromptRecord(project,number,options,{owningTabInstance}).prompt;
  return {prompt,created:true};
}

// Deterministic recovery for reviews accepted by the former open-string RESULT
// contract. Never translate findings into approval or discard their source bytes.
function recoverInvalidSemanticReviews(project,{owningTabInstance='APPLICATION'}={}){
  const invalid=['semanticReviews','semanticChallenges'].flatMap(collection=>workflow.recordsForCurrentScope(project,collection).filter(r=>!schema.SEMANTIC_REVIEW_RESULT_VALUES.includes(String(workflow.recordValue(r,collection==='semanticChallenges'?'DISPOSITION':'RESULT')||''))));
  const changes=Array.from({length:schema.STAGE_COUNT},(_,i)=>workflow.acceptedChanges(project,i+1)).flat().filter(c=>invalid.some(r=>r.rawResponseId===c.rawResponseId));
  if(!changes.length)return {project,changed:false};
  const next=cloneProject(project),recovered=[];
  for(const change of changes){if(!workflow.acceptedChanges(next,change.stage).some(c=>c.rawResponseId===change.rawResponseId))continue;
    const rows=invalid.filter(r=>r.rawResponseId===change.rawResponseId),reason=`Application contract repair: ${rows.length} recorded review findings used unsupported RESULT values or challenge dispositions. Return the complete review using ACCEPTED, REJECTED, PARTIAL, UNKNOWN, or DISAGREED. Reassess each original finding against its evidence; do not turn failed or unknown findings into approval to clear the gate.`;
    const event=workflow.invalidateAcceptedResponse(next,{stage:change.stage,rawResponseId:change.rawResponseId,reason,operatorLabel:'APPLICATION_CONTRACT_REPAIR'});recovered.push({stage:change.stage,rawResponseId:change.rawResponseId,eventId:event.eventId});
  }
  workflow.recalculate(next);
  const stage=Number(String(next.job?.CURRENT_STAGE||'').match(/\d+/)?.[0]),continuation=prepareStageContinuation(next,{stage,owningTabInstance});
  return {project:next,changed:true,recovered,continuation};
}

function correctHumanAuthorityCandidates(project,proposalId,corrections,{operator='HUMAN_OPERATOR'}={}){
  const next=clone(project);workflow.ensureShape(next);const proposal=findProposal(next,proposalId);if(!proposal)throw new Error('Response proposal does not exist.');if(proposal.status!=='PENDING_OPERATOR_REVIEW')throw new Error(`Response proposal is ${proposal.status}, not pending review.`);const map=object(corrections)?corrections:{},candidates=safe(proposal.humanAuthorityCandidates),changed=[],answers=[],clarifications=safe(next.projectData.userEntered.clarifications);
  for(const candidate of candidates){if(!Object.hasOwn(map,candidate.temporaryKey))continue;const supplied=map[candidate.temporaryKey],value=object(supplied)&&Object.hasOwn(supplied,'value')?supplied.value:supplied;if(hash.stableStringify(value)===hash.stableStringify(candidate.value))continue;const answerId=workflow.allocateInfrastructureId(next,'HUMAN-INPUT-ANSWER','humanInputAnswers'),answeredAt=now();const answer={answerId,requestId:'EXTERNAL_CONVERSATION_CORRECTION',jobId:next.job.JOB_ID,stage:proposal.stage,operation:proposal.envelope.operation,scope:clone(proposal.envelope.scope||{}),question:candidate.label,answer:clone(value),answerType:'EXTERNAL_CONVERSATION_CORRECTION',operatorLabel:operator,identityAssurance:'SELF_ASSERTED',affectedStageFields:clone(candidate.affectedStageFields||[]),affectedRecords:clone(candidate.affectedRecords||[]),answeredAt,authority:'User Job Input',externalResponsePointer:candidate.externalResponsePointer,claimedConversationBasis:candidate.claimedConversationBasis};next.projectData.humanInputAnswers.push(answer);answers.push(answer);clarifications.push({requestId:answer.requestId,question:candidate.label,answer:clone(value),answerType:answer.answerType,answerId,stage:proposal.stage,operation:proposal.envelope.operation,scope:clone(proposal.envelope.scope||{}),operatorLabel:operator,affectedStageFields:clone(candidate.affectedStageFields||[]),affectedRecords:clone(candidate.affectedRecords||[]),answeredAt});changed.push(`EXTERNAL_CONVERSATION_CORRECTION:${candidate.temporaryKey}`);}
  if(!changed.length)throw new Error('No human-authority candidate was corrected.');next.projectData.userEntered.clarifications=clarifications;const version=workflow.recordHumanInputVersion(next,changed,operator);for(const answer of answers)answer.inputVersion=version.version;proposal.status='STALE';proposal.invalidatedBy=version.inputVersionId;const raw=findRaw(next,proposal.rawResponseId);if(raw)raw.status='STALE_HUMAN_AUTHORITY_CORRECTION';const validation=findValidation(next,proposal.validationId);if(validation)validation.status='STALE_HUMAN_AUTHORITY_CORRECTION';finishReservation(next,promptRecordFor(next,{instructionId:proposal.promptId}),'REJECTED');for(const prompt of safe(next.projectData.generatedPrompts).filter(x=>(x.instructionId||x.promptId)===proposal.promptId&&!x.invalidatedBy))prompt.invalidatedBy=version.inputVersionId;for(const confirmation of safe(next.projectData.stageConfirmations).filter(x=>Number(x.stage)===Number(proposal.stage)&&!x.invalidatedBy))confirmation.invalidatedBy=version.inputVersionId;const replacement=createReplacementPrompt(next,{stage:proposal.stage,operation:proposal.envelope.operation,scope:proposal.envelope.scope,priorPromptId:proposal.promptId});workflow.addHistory(next,'EXTERNAL_CONVERSATION_HUMAN_AUTHORITY_CORRECTED',{stage:proposal.stage,proposalId,rawResponseId:proposal.rawResponseId,inputVersion:version.version,candidateKeys:changed,operator,replacementPromptId:replacement.instructionId});workflow.recalculate(next);return {project:next,version,correctedCount:changed.length,replacementPromptId:replacement.instructionId};
}

function reject(project,proposalId,{operator='HUMAN_OPERATOR',reason='Rejected after operator review.',requestCorrection=false,deferReplacement=false}={}){
  const next=clone(project);workflow.ensureShape(next);const proposal=findProposal(next,proposalId);if(!proposal)throw new Error('Response proposal does not exist.');if(proposal.status!=='PENDING_OPERATOR_REVIEW')throw new Error(`Response proposal is ${proposal.status}, not pending review.`);
  const rejectedResponseId=workflow.allocateInfrastructureId(next,'REJECTED-RESPONSE','rejectedResponses');const rejected={rejectedResponseId,rawResponseId:proposal.rawResponseId,proposalId,validationId:proposal.validationId,jobId:next.job.JOB_ID,stage:proposal.stage,operation:proposal.envelope.operation,scope:clone(proposal.envelope.scope||{}),operator,reason,requestCorrection:Boolean(requestCorrection),rejectedAt:now(),status:requestCorrection?'CORRECTION_REQUESTED':'REJECTED'};next.projectData.rejectedResponses.push(rejected);proposal.status=rejected.status;proposal.reviewedAt=rejected.rejectedAt;proposal.reviewedBy=operator;proposal.reviewNote=reason;const validation=findValidation(next,proposal.validationId);if(validation)validation.status=rejected.status;const raw=findRaw(next,proposal.rawResponseId);if(raw)raw.status=rejected.status;const receipt=findReceipt(next,proposal.receiptId);if(receipt){receipt.rejectedResponseId=rejectedResponseId;receipt.completionState=rejected.status;receipt.nextRequiredVerificationStage=`REGENERATE STAGE ${String(proposal.stage).padStart(2,'0')} RESPONSE`;}
  finishReservation(next,promptRecordFor(next,{instructionId:proposal.promptId}),'REJECTED');const d=disposition(next,'REJECTED_RESPONSE',{stage:proposal.stage,rawResponseId:proposal.rawResponseId,promptId:proposal.promptId,validationId:proposal.validationId,proposalId,receiptId:proposal.receiptId,details:{rejectedResponseId,reason,requestCorrection:Boolean(requestCorrection)}});rejected.dispositionId=d.dispositionId;workflow.addHistory(next,rejected.status,{stage:proposal.stage,rawResponseId:proposal.rawResponseId,proposalId,rejectedResponseId,reason});let replacementPromptId=null;if(requestCorrection&&!deferReplacement){const controlling=safe(next.projectData.generatedPrompts).find(x=>(x.instructionId||x.promptId)===proposal.promptId&&!x.invalidatedBy);if(controlling)controlling.invalidatedBy=rejectedResponseId;const replacement=createReplacementPrompt(next,{stage:proposal.stage,operation:proposal.envelope.operation,scope:proposal.envelope.scope,priorPromptId:proposal.promptId});replacementPromptId=replacement.instructionId;}workflow.recalculate(next);return {project:next,rejected,receipt,replacementPromptId};
}

function abandon(project,proposalId,{operator='HUMAN_OPERATOR',reason='Operator abandoned the pending attempt.',deferReplacement=false}={}){
  const next=clone(project);workflow.ensureShape(next);const proposal=findProposal(next,proposalId);if(!proposal)throw new Error('Response proposal does not exist.');if(proposal.status!=='PENDING_OPERATOR_REVIEW')throw new Error(`Response proposal is ${proposal.status}, not pending review.`);
  const at=now(),note=String(reason||'Operator abandoned the pending attempt.');proposal.status='ABANDONED_BY_OPERATOR';proposal.reviewedAt=at;proposal.reviewedBy=operator;proposal.reviewNote=note;const validation=findValidation(next,proposal.validationId);if(validation)validation.status='ABANDONED_BY_OPERATOR';const raw=findRaw(next,proposal.rawResponseId);if(raw)raw.status='ABANDONED_BY_OPERATOR';const receipt=findReceipt(next,proposal.receiptId);if(receipt){receipt.completionState='ABANDONED_BY_OPERATOR';receipt.nextRequiredVerificationStage=`REGENERATE STAGE ${String(proposal.stage).padStart(2,'0')} RESPONSE`;}
  finishReservation(next,promptRecordFor(next,{instructionId:proposal.promptId}),'CANCELLED');const d=disposition(next,'ABANDONED_RESPONSE',{stage:proposal.stage,rawResponseId:proposal.rawResponseId,promptId:proposal.promptId,validationId:proposal.validationId,proposalId,receiptId:proposal.receiptId,details:{operator,reason:note,canonicalAcceptedWorkChanged:false,newPromptRequired:true}});workflow.addHistory(next,'RESPONSE_ATTEMPT_ABANDONED',{stage:proposal.stage,rawResponseId:proposal.rawResponseId,proposalId,dispositionId:d.dispositionId,operator,reason:note,canonicalAcceptedWorkChanged:false,newPromptRequired:true});
  let replacement=null;if(!deferReplacement){const controlling=safe(next.projectData.generatedPrompts).find(x=>(x.instructionId||x.promptId)===proposal.promptId&&!x.invalidatedBy);if(controlling)controlling.invalidatedBy=d.dispositionId;replacement=createReplacementPrompt(next,{stage:proposal.stage,operation:proposal.envelope.operation,scope:proposal.envelope.scope,priorPromptId:proposal.promptId});}
  workflow.recalculate(next);return {project:next,disposition:d,receipt,replacementPromptId:replacement?.instructionId||null};
}

function answerHumanInput(project,answers,{operator='HUMAN_OPERATOR'}={}){
  const next=clone(project);workflow.ensureShape(next);const answerMap=object(answers)?answers:{},open=safe(next.projectData.humanInputRequests).filter(item=>upper(item.status)==='OPEN'&&Object.hasOwn(answerMap,item.requestId)&&/* an optional question left unanswered records no answer */!(item.blocking===false&&humanAnswerMissing(item,answerMap[item.requestId])));if(!open.length)throw new Error('No open human-input request received an answer.');const target={stage:Number(open[0].stage),operation:open[0].operation||'COMPLETE',scope:clone(open[0].scope||{}),priorPromptId:open[0].promptId||null};if(open.some(request=>!samePromptTarget(target,{stage:Number(request.stage),operation:request.operation||'COMPLETE',scope:request.scope||{}})||String(request.promptId||target.priorPromptId||'')!==String(target.priorPromptId||request.promptId||''))){const error=new Error('SAVE_HUMAN_INPUT may answer only one current stage-operation prompt target per transaction.');error.code='MULTIPLE_HUMAN_INPUT_PROMPT_TARGETS';throw error;}const changed=[],newAnswers=[],clarifications=safe(next.projectData.userEntered.clarifications);
  for(const request of open){const value=answerMap[request.requestId];validateHumanAnswer(request,value,next);const answerId=workflow.allocateInfrastructureId(next,'HUMAN-INPUT-ANSWER','humanInputAnswers');const record={answerId,requestId:request.requestId,jobId:next.job.JOB_ID,stage:request.stage,operation:request.operation||'COMPLETE',scope:clone(request.scope||{}),question:request.question,answer:clone(value),answerType:request.answerType,operatorLabel:operator,identityAssurance:'SELF_ASSERTED',affectedStageFields:clone(request.affectedStageFields||[]),affectedRecords:clone(request.affectedRecords||[]),answeredAt:now(),authority:'User Job Input'};next.projectData.humanInputAnswers.push(record);newAnswers.push(record);request.status='ANSWERED';request.answerId=answerId;request.answeredAt=record.answeredAt;clarifications.push({requestId:request.requestId,question:request.question,answer:clone(value),answerType:request.answerType,answerId,stage:request.stage,operation:record.operation,scope:clone(record.scope),operatorLabel:operator,affectedStageFields:clone(request.affectedStageFields||[]),affectedRecords:clone(request.affectedRecords||[]),answeredAt:record.answeredAt});changed.push(`CLARIFICATION:${request.requestId}`);}
  next.projectData.userEntered.clarifications=clarifications;const version=workflow.recordHumanInputVersion(next,changed,operator);for(const answer of newAnswers)answer.inputVersion=version.version;const stage=target.stage;
  for(const proposal of safe(next.projectData.responseProposals).filter(x=>Number(x.stage)===stage&&x.status==='PENDING_OPERATOR_REVIEW')){proposal.status='STALE';proposal.invalidatedBy=version.inputVersionId;}for(const prompt of safe(next.projectData.generatedPrompts).filter(x=>Number(x.stage)===stage&&!x.invalidatedBy))prompt.invalidatedBy=version.inputVersionId;for(const confirmation of safe(next.projectData.stageConfirmations).filter(x=>Number(x.stage)===stage&&!x.invalidatedBy))confirmation.invalidatedBy=version.inputVersionId;/* Every instruction of this stage is retired by the new input version, so its still unanswered optional questions close as invalidated. */workflow.closeOptionalHumanRequests(next,stage,version.inputVersionId);
  const generated=createReplacementPrompt(next,target),generatedPromptIds=[generated.instructionId];workflow.addHistory(next,'HUMAN_INPUT_REQUESTS_ANSWERED',{answerCount:changed.length,inputVersion:version.version,requestIds:changed,generatedPromptIds});workflow.recalculate(next);return {project:next,version,answeredCount:changed.length,generatedPromptIds};
}

globalThis.closedLoopResponseIngestion=Object.freeze({version:'closed-loop-response-ingestion/6',proposalAccepted,proposalAcceptanceBlock,TOP_LEVEL_KEYS,RECORD_KEYS,EVIDENCE_KEYS,QUESTION_KEYS,HUMAN_AUTHORITY_CANDIDATE_KEYS,ATTACHMENT_KEYS,ANSWER_TYPES,operationProvidesReference,strictParse,parsePreservedResponse,scanJsonAmbiguity,validateValue,validateHumanAnswer,validateEnvelope,responseMediaTypeAllowed,validationAwaitsReturnedFiles,planProposal,proposalPreconditions,captureRaw,attachmentSlotPlan,returnedSlotFilename,validateInboundResponseArchive,bindAttachmentSlots,prepareCaptured,prepare,recordUndecodableResponseFile,commit,prepareAcceptanceCandidate,validateAcceptanceCandidate,classifyHumanAuthorityCandidates,existingHumanAuthorityAnswer,restoredCandidateBinding,stagedResponseRecoveryStatus,stagedResponseCleanupStatus,acceptanceImpact,assertAcceptanceConfirmation,prepareStageContinuation,recoverInvalidSemanticReviews,correctHumanAuthorityCandidates,reject,abandon,answerHumanInput,findProposal,findReceipt,findRaw,findValidation});
})();
;(()=>{
'use strict';
const PREVIOUS_RESPONSE_SCHEMA_EXPLICIT='closed-loop-stage-response/2';
const base=globalThis.closedLoopResponseIngestion;
if(base)globalThis.closedLoopResponseIngestion=Object.freeze({...base,PREVIOUS_RESPONSE_SCHEMA:PREVIOUS_RESPONSE_SCHEMA_EXPLICIT});
})();
