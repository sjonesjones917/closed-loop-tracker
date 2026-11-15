import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';


const revision=execFileSync('git',['rev-parse','HEAD'],{timeout:30000,killSignal:'SIGKILL',encoding:'utf8'}).trim();
const app=fs.readFileSync(process.env.APP_SOURCE||'app-core.js','utf8');
const r=projectStoreRuntime(),{runtime,store,engine,copy}=r;
const source=await store.createProject({commandId:'AUTHORIZE-IDENTITY-REPRODUCTION'});
source.job.JOB_TITLE='Source project';
Object.assign(runtime,{current:source,engine:r.engine,core:r.core,projectStore:store,clone:copy,announce(){},render(){},recordMobileOperation:async()=>{},reportActionFailure(error){throw typeof error==='string'?new Error(error):error;},persistReplacement:async next=>{runtime.current=await store.writeProject(next,{expectedProjectRevision:runtime.current.revision});}});
vm.runInContext(app.slice(app.indexOf('const artifactIdFor='),app.indexOf('async function digestFile('))+'\nglobalThis.register=registerStageFiles;',runtime,{filename:'app-core.js:file-intake-authority'});
const file=new File(['Published external source bytes'],'source.txt',{type:'text/plain'});
await runtime.register([file]);
const accepted=await store.readProject(source.job.JOB_ID);
const artifacts=engine.records(accepted,'artifacts');
assert.equal(artifacts.length,1,'Fixture must reach actual file intake and its durable canonical record.');
const id=engine.recordId(artifacts[0],'artifacts'),prefix=runtime.closedLoopWorkflowSchema.RECORD_SCHEMAS.artifacts.prefix;
const report={sourceRevision:revision,operation:'Actual registerStageFiles handler, durable byte storage and canonical metadata commit',expected:'Every canonical artifact identity is allocated under closed-loop-id/1 and has a matching authoritative receipt in the same committed version.',actualArtifactId:id,requiredPattern:`^${prefix}-[0-9a-v]{32}$`,allocationReceipts:accepted.projectData.allocationReceipts.filter(row=>row.resultingId===id)};
assert.match(id,new RegExp(`^${prefix}-[0-9a-v]{32}$`),'CANONICAL_INTAKE_IDENTITY_ORACLE: file intake must use the registered canonical artifact allocator.');
assert.equal(accepted.projectData.allocationReceipts.filter(row=>row.resultingId===id).length,1,'CANONICAL_INTAKE_RECEIPT_ORACLE: committed artifact identity has one authoritative allocation receipt.');

// Specification 6.5A, closed-loop-raw-units/1: a supplied file whose exact bytes are valid UTF-8 keeps its physical line
// units, and "BOM bytes, if present, remain part of the exact projection, not silently removed". A file saved with a
// byte-order mark (a spreadsheet "CSV UTF-8" export) must therefore not fall back to one whole-file unit, the mark stays
// in the first unit, and a project holding such a file must still copy. Each fault restores one former decision in the
// actual source and must be caught.
const intakeBomFaults={
 'bom-dropped-from-kept-text':['app-core.js',"text:await suppliedUtf8BomPrefix(file)+await file.text()","text:await file.text()",'INTAKE_BOM_LINE_UNITS_ORACLE'],
 'copy-requires-bomless-text':['project-store.js',"!sameCopiedTextProjection(text.text,await row.blob.text())","await row.blob.text()!==text.text",'INTAKE_BOM_COPY_ORACLE']
};
async function intakeTextKeepsBom(fault=null){
 let owner=app,options={};
 if(fault!==null){const [file,before,after]=intakeBomFaults[fault],text=file==='app-core.js'?app:fs.readFileSync(file,'utf8');assert.equal(text.split(before).length,2,'INTAKE_BOM_FAULT_ANCHOR: '+fault);if(file==='app-core.js')owner=app.replace(before,after);else options={fault:{file,id:fault,before,after}};}
 const t=projectStoreRuntime(options),project=await t.store.createProject({commandId:'INTAKE-TEXT-KEEPS-BOM'});
 Object.assign(t.runtime,{current:project,engine:t.engine,core:t.core,projectStore:t.store,clone:t.copy,announce(){},render(){},recordMobileOperation:async()=>{},reportActionFailure(error){throw typeof error==='string'?new Error(error):error;},persistReplacement:async next=>{t.runtime.current=await t.store.writeProject(next,{expectedProjectRevision:t.runtime.current.revision});}});
 vm.runInContext(owner.slice(owner.indexOf('const artifactIdFor='),owner.indexOf('async function digestFile('))+'\nglobalThis.register=registerStageFiles;',t.runtime,{filename:'app-core.js:file-intake-bom'});
 const mark=[0xef,0xbb,0xbf],encode=text=>[...new TextEncoder().encode(text)],bytes=(...parts)=>Uint8Array.from(parts.flat());
 const cases=[
  {name:'excel-export.csv',type:'text/csv',bytes:bytes(mark,encode('name,quantity\r\nwidget,2\r\n')),marks:1,units:2},
  {name:'notes.txt',type:'text/plain',bytes:bytes(mark,encode('gamma\ndelta\n')),marks:1,units:2},
  {name:'unterminated.md',type:'',bytes:bytes(mark,encode('first line\nlast line without a terminator')),marks:1,units:2},
  {name:'two-marks.txt',type:'text/plain',bytes:bytes(mark,mark,encode('after two marks\n')),marks:2,units:1},
  {name:'mark-only.txt',type:'text/plain',bytes:bytes(mark),marks:1,units:1},
  {name:'plain.csv',type:'text/csv',bytes:bytes(encode('name,quantity\r\nwidget,2\r\n')),marks:0,units:2},
  {name:'two-bytes.txt',type:'text/plain',bytes:bytes(encode('ab')),marks:0,units:1},
  {name:'mark-then-invalid.txt',type:'text/plain',bytes:bytes(mark,encode('valid line\n'),[0xff,0xfe]),marks:1,units:null}
 ];
 await t.runtime.register(cases.map(row=>new File([row.bytes],row.name,{type:row.type})));
 const saved=await t.store.readProject(project.job.JOB_ID),manifest=t.engine.intakeCoverageManifest(saved),rows=[];
 const units=(projection,target,name)=>{const artifact=t.engine.records(target,'artifacts').find(item=>t.engine.recordValue(item,'FILENAME')===name);assert(artifact,'INTAKE_BOM_FIXTURE_ORACLE: '+name);const id=t.engine.recordId(artifact,'artifacts');return {id,inventory:projection.units.filter(unit=>unit.kind==='SUPPLIED_MATERIAL'&&unit.artifactId===id),content:projection.units.filter(unit=>unit.kind==='SUPPLIED_MATERIAL_CONTENT'&&unit.artifactId===id)};};
 assert.equal(t.engine.records(saved,'artifacts').length,cases.length,'INTAKE_BOM_FIXTURE_ORACLE');
 for(const row of cases){
  const {id,inventory,content}=units(manifest,saved,row.name),kept=saved.projectData.userEntered.suppliedArtifactText?.[id];
  assert.equal(inventory.length,1,'INTAKE_BOM_INVENTORY_ORACLE: '+row.name);
  if(row.units!==null){
   const exact=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(row.bytes);
   assert.equal(inventory[0].unitizationBasis,'VERIFIED_UTF8_PHYSICAL_LINES','INTAKE_BOM_LINE_UNITS_ORACLE: '+row.name+' was left as one whole-file unit.');
   assert.equal(content.length,row.units,'INTAKE_BOM_LINE_UNITS_ORACLE: '+row.name+' line units.');
   assert.equal(content.map(unit=>unit.rawValueText).join(''),exact,'INTAKE_BOM_EXACT_PROJECTION_ORACLE: '+row.name);
   assert.deepEqual([...Buffer.from(kept.text,'utf8')],[...row.bytes],'INTAKE_BOM_EXACT_PROJECTION_ORACLE: the kept text of '+row.name+' must re-encode to the stored bytes.');
   let marks=0;while(content[0].rawValueText.charCodeAt(marks)===0xfeff)marks++;
   assert.equal(marks,row.marks,'INTAKE_BOM_RETAINED_ORACLE: '+row.name+' must keep exactly its own leading marks in the first unit.');
  }else{
   assert.equal(inventory[0].unitizationBasis,'WHOLE_FILE_NO_MECHANICALLY_AVAILABLE_SUBDIVISION','INTAKE_BOM_INEXACT_WHOLE_FILE_ORACLE: '+row.name);
   assert.equal(content.length,0,'INTAKE_BOM_INEXACT_WHOLE_FILE_ORACLE: '+row.name);
  }
  rows.push({filename:row.name,byteSize:row.bytes.length,leadingMarks:row.marks,unitizationBasis:inventory[0].unitizationBasis,contentUnits:content.length});
 }
 // The production project copy rechecks every kept text against its stored bytes.
 let copied;try{copied=await t.store.createProject({commandId:'INTAKE-TEXT-KEEPS-BOM-COPY',sourceJobId:saved.job.JOB_ID,expectedSourceSha256:saved.projectSha256});}catch(error){throw new Error('INTAKE_BOM_COPY_ORACLE: a project holding a supplied file with a byte-order mark must copy: '+(error?.code||'')+' '+(error?.message||error));}
 const copiedManifest=t.engine.intakeCoverageManifest(copied);
 for(const row of cases)assert.equal(units(copiedManifest,copied,row.name).content.length,row.units??0,'INTAKE_BOM_COPY_ORACLE: '+row.name);
 return rows;
}
const intakeBomRows=await intakeTextKeepsBom(),intakeBomFaultRows=[];
for(const [name,[,,,oracle]] of Object.entries(intakeBomFaults)){
 await assert.rejects(()=>intakeTextKeepsBom(name),error=>String(error?.message).includes(oracle),'INTAKE_BOM_INTENDED_SOURCE_FAULT_ORACLE: '+name);
 intakeBomFaultRows.push({name,oracle,detected:true});
}
Object.assign(report,{intakeTextKeepsBom:'PASS',intakeBomRows,intakeBomFaults:intakeBomFaultRows});

// The free-text inventory is optional. Actual retained input custody, rather
// than that text or an arbitrary view entry, must drive the one-time file hint.
const inputMarkupStart=app.indexOf('function stageOneInputCorrectionMarkup('),markupStart=app.indexOf('function artifactControlMarkup(',inputMarkupStart),markupEnd=app.indexOf('function runBatchMarkup(',markupStart);
assert.ok(inputMarkupStart>=0&&markupStart>inputMarkupStart&&markupEnd>markupStart,'Actual file-panel presentation owner and its Stage 01 input-correction dependency are required.');
Object.assign(runtime,{safe:engine.safe,esc:String,details:()=>'',displayedStageAction:()=>({expectedReturnFiles:[]}),currentStageProduct:()=>null});
vm.runInContext(app.slice(inputMarkupStart,markupEnd),runtime,{filename:'app-core.js:artifactControlMarkup'});
assert.equal(typeof runtime.stageOneInputCorrectionMarkup,'function','Actual Stage 01 input-correction presentation dependency must load with the file-panel owner.');
const guidance=project=>{runtime.current=project;return runtime.artifactControlMarkup(1,false);};
assert.equal(String(accepted.job.SUPPLIED_MATERIALS_INVENTORY||'').trim(),'');
assert.equal(engine.currentAuthorizedInputArtifacts(accepted).length,1);
assert.equal(engine.timingArtifactAvailability(accepted,id),'TRUE');
const retainedGuidance=guidance(accepted);
assert.doesNotMatch(retainedGuidance,/none is currently recorded as supplied project material/,'RETAINED_INTAKE_GUIDANCE_ORACLE: stored input must not be described as absent.');
assert.match(retainedGuidance,/1 supplied Stage 01 file is retained with verified bytes/,'RETAINED_INTAKE_GUIDANCE_ORACLE: actual registered bytes must be acknowledged without a manual inventory entry.');
assert.match(retainedGuidance,/Do not attach it again/,'RETAINED_INTAKE_ONCE_ORACLE');
const empty=r.core.createBlankState('JOB-EMPTY-INTAKE-GUIDANCE');engine.ensureShape(empty);
assert.match(guidance(empty),/No separate intent file is required/,'EMPTY_INTAKE_GUIDANCE_ORACLE');
assert.doesNotMatch(guidance(empty),/retained with verified bytes/,'EMPTY_INTAKE_GUIDANCE_ORACLE');
const metadataOnly=copy(empty);metadataOnly.stages[1].authorizedFiles=copy(accepted.stages[1].authorizedFiles);
assert.doesNotMatch(guidance(metadataOnly),/retained with verified bytes/,'METADATA_ONLY_INTAKE_GUIDANCE_ORACLE');
const declaredOnly=copy(empty);declaredOnly.job.SUPPLIED_MATERIALS_INVENTORY='declared-but-unselected.txt';
assert.match(guidance(declaredOnly),/attach each supplied Stage 01 input only once/,'DECLARED_INTAKE_GUIDANCE_ORACLE');
assert.doesNotMatch(guidance(declaredOnly),/retained with verified bytes/,'DECLARED_ONLY_INTAKE_GUIDANCE_ORACLE');
await store.deleteArtifact(id,accepted.job.JOB_ID);
assert.notEqual(engine.timingArtifactAvailability(accepted,id),'TRUE');
assert.doesNotMatch(guidance(accepted),/retained with verified bytes/,'MISSING_BYTE_INTAKE_GUIDANCE_ORACLE');
Object.assign(report,{oneTimeFileGuidance:'PASS',actualRegisteredInput:true,optionalInventoryEmpty:true,emptyAndDeclaredAndMetadataOnlyControls:true,missingBytesNeverClaimedRetained:true});

// Specification 6.5A emits physical line units wherever the exact bytes are valid
// UTF-8 that the text projection re-encodes; 19.9 makes the file name and the
// browser media type claims. The actual intake handler must therefore keep the
// text of every such supplied file whatever it is called, and of no other file.
// Each fault restores one unsound decision in the actual source and must be caught.
const intakeTextFaults={
 'name-and-type-decide-text':['else if(await exactUtf8(file)){','else if(false){','INTAKE_TEXT_FOLLOWS_BYTES_ORACLE'],
 'length-alone-decides-text':['else if(await exactUtf8(file)){','else if(true){','INTAKE_NON_UTF8_NOT_READ_AS_TEXT_ORACLE']
};
async function intakeTextFollowsBytes(fault=null){
 let owner=app;if(fault!==null){const [before,after]=intakeTextFaults[fault];assert.equal(owner.split(before).length,2,'INTAKE_TEXT_FAULT_ANCHOR: '+fault);owner=owner.replace(before,after);}
 const t=projectStoreRuntime(),project=await t.store.createProject({commandId:'INTAKE-TEXT-FOLLOWS-BYTES'});
 Object.assign(t.runtime,{current:project,engine:t.engine,core:t.core,projectStore:t.store,clone:t.copy,announce(){},render(){},recordMobileOperation:async()=>{},reportActionFailure(error){throw typeof error==='string'?new Error(error):error;},persistReplacement:async next=>{t.runtime.current=await t.store.writeProject(next,{expectedProjectRevision:t.runtime.current.revision});}});
 vm.runInContext(owner.slice(owner.indexOf('const artifactIdFor='),owner.indexOf('async function digestFile('))+'\nglobalThis.register=registerStageFiles;',t.runtime,{filename:'app-core.js:file-intake-text'});
 const encode=text=>new TextEncoder().encode(text),join=(...parts)=>Uint8Array.from(parts.flatMap(part=>[...part])),lines=name=>name+' first requirement.\r\n'+name+' second requirement é🙂.\n'+name+' last requirement.';
 // A four-byte character straddles the 64 KiB slice boundary; a late invalid
 // byte sits beyond the first slice; a truncated three-byte prefix decodes to
 // one replacement character of the same encoded length.
 const straddling='a'.repeat(65534)+'🙂\nafter the boundary.',lateInvalid=join(encode('b'.repeat(70000)+'\n'),[0xff]),sameLength=join(encode('Requirement A.\n'),[0xf0,0x9f,0x98],encode('\nRequirement B.'));
 const cases=[
  {name:'notes.txt',type:'text/plain',bytes:encode(lines('notes.txt')),units:3},
  {name:'notes.rst',type:'',bytes:encode(lines('notes.rst')),units:3},
  {name:'README',type:'',bytes:encode(lines('README')),units:3},
  {name:'logo.svg',type:'image/svg+xml',bytes:encode(lines('logo.svg')),units:3},
  {name:'config.toml',type:'application/octet-stream',bytes:encode(lines('config.toml')),units:3},
  {name:'straddling.dat',type:'',bytes:encode(straddling),units:2},
  {name:'image.bin',type:'application/octet-stream',bytes:Uint8Array.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0xff,0xfe,0x00]),units:null},
  {name:'latin1.dat',type:'',bytes:join(encode('Caf'),[0xe9],encode(' requirement.\nSecond requirement.')),units:null},
  {name:'late-invalid.dat',type:'',bytes:lateInvalid,units:null},
  {name:'truncated.dat',type:'',bytes:join(encode('Complete line.\nIncomplete '),[0xe2,0x82]),units:null},
  {name:'same-length.dat',type:'',bytes:sameLength,units:null},
  {name:'bom.rst',type:'',bytes:join([0xef,0xbb,0xbf],encode(lines('bom.rst'))),units:3}
 ];
 const files=cases.map(row=>{const file=new File([row.bytes],row.name,{type:row.type});
  // Bytes that are not valid UTF-8 are rejected slice by slice and never read whole as text.
  if(row.units===null)file.text=async()=>{throw new Error('INTAKE_NON_UTF8_NOT_READ_AS_TEXT_ORACLE: '+row.name);};return file;});
 await t.runtime.register(files);
 const saved=await t.store.readProject(project.job.JOB_ID),manifest=t.engine.intakeCoverageManifest(saved),rows=[];
 assert.equal(t.engine.records(saved,'artifacts').length,cases.length,'INTAKE_TEXT_FIXTURE_ORACLE');
 for(const row of cases){
  const artifact=t.engine.records(saved,'artifacts').find(item=>t.engine.recordValue(item,'FILENAME')===row.name);assert(artifact,'INTAKE_TEXT_FIXTURE_ORACLE: '+row.name);
  const id=t.engine.recordId(artifact,'artifacts'),inventory=manifest.units.filter(unit=>unit.kind==='SUPPLIED_MATERIAL'&&unit.artifactId===id),content=manifest.units.filter(unit=>unit.kind==='SUPPLIED_MATERIAL_CONTENT'&&unit.artifactId===id),cached=saved.projectData.userEntered.suppliedArtifactText?.[id];
  assert.equal(inventory.length,1,'INTAKE_TEXT_INVENTORY_ORACLE: '+row.name);
  if(row.units!==null){
   const exact=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(row.bytes);
   assert.equal(inventory[0].unitizationBasis,'VERIFIED_UTF8_PHYSICAL_LINES','INTAKE_TEXT_FOLLOWS_BYTES_ORACLE: '+row.name+' was left as one whole-file unit.');
   assert.equal(content.length,row.units,'INTAKE_TEXT_FOLLOWS_BYTES_ORACLE: '+row.name+' line units.');
   assert.equal(content.map(unit=>unit.rawValueText).join(''),exact,'INTAKE_TEXT_EXACT_PROJECTION_ORACLE: '+row.name);
   // Project copy requires the kept text to be the exact text of the stored bytes, a leading byte-order mark included.
   assert.deepEqual([...Buffer.from(cached?.text??'','utf8')],[...row.bytes],'INTAKE_TEXT_COPY_PROJECTION_ORACLE: '+row.name);
  }else{
   assert.equal(inventory[0].unitizationBasis,'WHOLE_FILE_NO_MECHANICALLY_AVAILABLE_SUBDIVISION','INTAKE_NON_UTF8_WHOLE_FILE_ORACLE: '+row.name);
   assert.equal(content.length,0,'INTAKE_NON_UTF8_WHOLE_FILE_ORACLE: '+row.name);
   assert.equal(cached,undefined,'INTAKE_NON_UTF8_NOT_READ_AS_TEXT_ORACLE: '+row.name+' kept an inexact text projection.');
  }
  rows.push({filename:row.name,browserMediaType:row.type,byteSize:row.bytes.length,unitizationBasis:inventory[0].unitizationBasis,contentUnits:content.length,textKept:Boolean(cached)});
 }
 // The production project copy rechecks every kept text against its stored bytes.
 const copied=await t.store.createProject({commandId:'INTAKE-TEXT-FOLLOWS-BYTES-COPY',sourceJobId:saved.job.JOB_ID,expectedSourceSha256:saved.projectSha256}),copiedManifest=t.engine.intakeCoverageManifest(copied);
 for(const row of cases){const artifact=t.engine.records(copied,'artifacts').find(item=>t.engine.recordValue(item,'FILENAME')===row.name);assert(artifact,'INTAKE_TEXT_COPY_ORACLE: '+row.name);assert.equal(copiedManifest.units.filter(unit=>unit.kind==='SUPPLIED_MATERIAL_CONTENT'&&unit.artifactId===t.engine.recordId(artifact,'artifacts')).length,row.units??0,'INTAKE_TEXT_COPY_ORACLE: '+row.name);}
 return rows;
}
const intakeTextRows=await intakeTextFollowsBytes(),intakeTextFaultRows=[];
for(const [name,[, ,oracle]] of Object.entries(intakeTextFaults)){
 await assert.rejects(()=>intakeTextFollowsBytes(name),error=>String(error?.message).includes(oracle),'INTAKE_TEXT_INTENDED_SOURCE_FAULT_ORACLE: '+name);
 intakeTextFaultRows.push({name,oracle,detected:true});
}
Object.assign(report,{intakeTextFollowsBytes:'PASS',intakeTextRows,intakeTextFaults:intakeTextFaultRows});
console.log(JSON.stringify(report,null,2));
