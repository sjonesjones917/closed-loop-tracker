import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';
import {zipFixture,fixtureCrc32} from './test-inbound-archive-parser.mjs';
import {createHash} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';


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
// Amendment C1 (closed-loop-raw-units-zip/1) with specification 6.5A L430 and L483: a supplied ZIP is opened at
// intake. The archive stays one stored file; its member listing is recorded once at attach, every file member becomes
// its own accounted unit with the application's hash, and the exact UTF-8 lines of text members become line units.
// Directories, __MACOSX resource forks, AppleDouble and .DS_Store entries are listed structure without units. An
// archive the decoder refuses is kept and marked blocked, with no member listed. ZIP-based document formats stay whole
// files. Archives come from the Mac's own tools where present and from hand-built bytes everywhere; each fault restores
// one former decision in the actual source and must be caught.
const zipIntakeFaults={
 'archive-never-opened':['app-core.js','if(!await suppliedZipCandidate(fileList[index],stored.filename))continue;','continue;','ZIP_INTAKE_ENUMERATION_ORACLE'],
 'listing-mirrored-as-user-input':['workflow-engine.js',"'suppliedArtifactText','suppliedArchiveMembers',","'suppliedArtifactText',",'ZIP_INTAKE_LISTING_NOT_USER_INPUT_ORACLE'],
 'directory-entries-refused':['project-store.js','if(special&&!intake)throw','if(special)throw','ZIP_INTAKE_ENUMERATION_ORACLE']
};
// Values from the application realm compare by their data.
const sameData=(actual,expected,message)=>assert.deepEqual(JSON.parse(JSON.stringify(actual)),JSON.parse(JSON.stringify(expected)),message);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
// Independent central-directory reader: member names in directory order.
function centralNames(bytes){const b=Buffer.from(bytes);let end=b.length-22;while(end>=0&&b.readUInt32LE(end)!==0x06054b50)end--;const names=[];let at=b.readUInt32LE(end+16);for(let i=0;i<b.readUInt16LE(end+10);i++){const n=b.readUInt16LE(at+28),x=b.readUInt16LE(at+30),c=b.readUInt16LE(at+32);names.push(b.subarray(at+46,at+46+n).toString('utf8'));at+=46+n+x+c;}return names;}
const zipTree={'a.txt':Buffer.from('alpha line 1\nalpha line 2\n'),'sub/b.md':Buffer.from('beta\n'),'bin.dat':Buffer.from(Array.from({length:3000},(_,i)=>(i*131+7)&255))};
const appleDouble=Buffer.concat([Buffer.from([0,5,22,7,0,2,0,0]),Buffer.from('Mac OS X        '),Buffer.alloc(140,1)]);
function handBuiltDittoArchive(){
 // The layout ditto -c -k --sequesterRsrc --keepParent writes: Unix directory modes, DEFLATE members with data
 // descriptors, and a __MACOSX tree of AppleDouble resource forks.
 const dir=path=>({path,bytes:'',flags:0,attributes:(0x41ed4000)>>>0}),file=(path,bytes)=>({path,bytes,method:8,descriptor:true,flags:8,attributes:(0x81a44000)>>>0});
 return zipFixture([dir('pack/'),dir('pack/sub/'),file('pack/sub/b.md',zipTree['sub/b.md']),dir('__MACOSX/'),dir('__MACOSX/pack/'),dir('__MACOSX/pack/sub/'),file('__MACOSX/pack/sub/._b.md',appleDouble),file('pack/a.txt',zipTree['a.txt']),file('__MACOSX/pack/._a.txt',appleDouble),file('pack/bin.dat',zipTree['bin.dat']),file('__MACOSX/pack/._bin.dat',appleDouble),{path:'pack/.DS_Store',bytes:Buffer.from([0,0,0,1,0x42,0x75,0x64,0x31,9,9]),method:0,attributes:(0x81a44000)>>>0}],{comment:''}).bytes;
}
function toolArchives(){
 const out=[],root=fs.mkdtempSync(path.join(os.tmpdir(),'clrt-zip-intake-'));
 try{
  for(const [name,bytes] of Object.entries(zipTree)){const target=path.join(root,'pack',name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes);}
  const tools=[['ditto-sequester-keep-parent','ditto',['-c','-k','--sequesterRsrc','--keepParent','pack'],'pack/'],['ditto-contents','ditto',['-c','-k','pack'],''],['zip-stored','zip',['-q','-r','-0'],'pack/',['pack']],['zip-deflate','zip',['-q','-r'],'pack/',['pack']]];
  for(const [id,command,args,prefix,after=[]] of tools){
   const target=path.join(root,id+'.zip');
   try{execFileSync(command,command==='ditto'?[...args,target]:[...args,target,...after],{cwd:root,timeout:60000,killSignal:'SIGKILL',stdio:'ignore'});}catch(error){if(error.code==='ENOENT'&&!(process.platform==='darwin'))continue;throw error;}
   out.push({id,filename:id+'.zip',bytes:fs.readFileSync(target),prefix,tool:command});
  }
 }finally{fs.rmSync(root,{recursive:true,force:true});}
 if(process.platform==='darwin')sameData(out.map(row=>row.id),['ditto-sequester-keep-parent','ditto-contents','zip-stored','zip-deflate'],'ZIP_INTAKE_MAC_TOOL_ORACLE: the Mac tools must produce every archive.');
 return out;
}
async function suppliedZipIntake(fault=null){
 let owner=app,options={};
 if(fault!==null){const [file,before,after]=zipIntakeFaults[fault],text=file==='app-core.js'?app:fs.readFileSync(file,'utf8');assert.equal(text.split(before).length,2,'ZIP_INTAKE_FAULT_ANCHOR: '+fault);if(file==='app-core.js')owner=app.replace(before,after);else options={sourceOverrides:{[file]:text.replace(before,after)}};}
 const t=projectStoreRuntime(options),project=await t.store.createProject({commandId:'SUPPLIED-ZIP-INTAKE'}),notices=[];
 Object.assign(t.runtime,{current:project,engine:t.engine,core:t.core,projectStore:t.store,clone:t.copy,announce(message){notices.push(String(message));},render(){},recordMobileOperation:async()=>{},withStorageActivity:async(label,run)=>run(),reportActionFailure(error){throw typeof error==='string'?new Error(error):error;},persistReplacement:async next=>{t.runtime.current=await t.store.writeProject(next,{expectedProjectRevision:t.runtime.current.revision});}});
 vm.runInContext(owner.slice(owner.indexOf('const artifactIdFor='),owner.indexOf('async function digestFile('))+'\nglobalThis.register=registerStageFiles;',t.runtime,{filename:'app-core.js:file-intake-zip'});
 const enumerated=[{id:'hand-built-ditto-layout',filename:'hand-built.zip',bytes:handBuiltDittoArchive(),prefix:'pack/',tool:'hand-built'},...toolArchives()];
 const nestedInner=zipFixture([{path:'deep.txt',bytes:'deep\n'}]).bytes,officeBytes=zipFixture([{path:'[Content_Types].xml',bytes:'<Types/>'},{path:'word/document.xml',bytes:'<w:document/>'}]).bytes;
 const many=Array.from({length:28},(_,i)=>({path:`m${i}.txt`,bytes:'x'})),badCrc=zipFixture([{path:'a.txt',bytes:'checked bytes\n',crc:0x12345678}]).bytes;
 const blocked=[
  ['bad-crc.zip',badCrc,'INBOUND_ARCHIVE_CRC_MISMATCH'],
  ['not-a-zip.zip',Buffer.from('These are plain text bytes that only claim to be a ZIP archive.\n'),'INBOUND_ARCHIVE_INVALID'],
  ['encrypted.zip',zipFixture([{path:'secret.txt',bytes:'x',flags:0x801}]).bytes,'INBOUND_ARCHIVE_UNSUPPORTED'],
  ['bzip2.zip',zipFixture([{path:'a.txt',bytes:'x',method:12,compressed:Buffer.from('x')}]).bytes,'INBOUND_ARCHIVE_UNSUPPORTED'],
  ['traversal.zip',zipFixture([{path:'../escape.txt',bytes:'x'}]).bytes,'INBOUND_ARCHIVE_UNSAFE_PATH'],
  ['absolute.zip',zipFixture([{path:'/etc/escape.txt',bytes:'x'}]).bytes,'INBOUND_ARCHIVE_UNSAFE_PATH'],
  ['duplicate.zip',zipFixture([{path:'same.txt',bytes:'x'},{path:'same.txt',bytes:'y'}]).bytes,'INBOUND_ARCHIVE_PATH_COLLISION'],
  ['directory-file-clash.zip',zipFixture([{path:'clash/',bytes:'',attributes:(0x41ed4000)>>>0},{path:'clash',bytes:'x'}]).bytes,'INBOUND_ARCHIVE_PATH_COLLISION'],
  ['symlink.zip',zipFixture([{path:'link',bytes:'target',attributes:(0xa1ff<<16)>>>0}]).bytes,'INBOUND_ARCHIVE_INVALID'],
  ['too-many.zip',zipFixture(many).bytes,'INBOUND_ARCHIVE_LIMIT']
 ];
 const extra=[['nested.zip',zipFixture([{path:'inner.zip',bytes:nestedInner},{path:'note.txt',bytes:'outer note\n',method:8}]).bytes],['wide.zip',zipFixture([{path:'wide.txt',bytes:'zip64 sizes\n',zip64:true,descriptor:true}],{zip64End:true}).bytes],['report.docx',officeBytes]];
 const files=[...enumerated.map(row=>new File([row.bytes],row.filename,{type:'application/zip'})),...blocked.map(([name,bytes])=>new File([bytes],name,{type:''})),...extra.map(([name,bytes])=>new File([bytes],name,{type:''}))];
 await t.runtime.register(files);
 const saved=await t.store.readProject(project.job.JOB_ID),manifest=t.engine.intakeCoverageManifest(saved),listings=saved.projectData.userEntered.suppliedArchiveMembers||{},rows=[];
 assert.equal(t.engine.records(saved,'artifacts').length,files.length,'ZIP_INTAKE_ATTACH_ORACLE: every archive, listed or not, is kept as one stored file.');
 const idOf=name=>t.engine.recordId(t.engine.records(saved,'artifacts').find(item=>t.engine.recordValue(item,'FILENAME')===name),'artifacts'),unitsOf=(id,kind)=>manifest.units.filter(unit=>unit.kind===kind&&unit.artifactId===id);
 assert.equal(manifest.units.some(unit=>String(unit.sourceLocation).startsWith('projectData.userEntered.suppliedArchiveMembers')),false,'ZIP_INTAKE_LISTING_NOT_USER_INPUT_ORACLE: the listing must not be enumerated as original user input.');
 for(const row of enumerated){
  const id=idOf(row.filename),listing=listings[id];
  assert.equal(listing?.status,'ENUMERATED','ZIP_INTAKE_ENUMERATION_ORACLE: '+row.id+' '+JSON.stringify(listing&&{status:listing.status,blockedCode:listing.blockedCode}));
  assert.equal(listing.archiveSha256,sha(row.bytes));assert.equal(listing.archiveByteSize,row.bytes.length);
  sameData(listing.members.map(member=>member.rawFilename),centralNames(row.bytes),'ZIP_INTAKE_DIRECTORY_ORDER_ORACLE: '+row.id);
  for(const member of listing.members){
   const relative=member.canonicalPath.startsWith(row.prefix)?member.canonicalPath.slice(row.prefix.length):null,source=relative===null?undefined:zipTree[relative];
   const expectedKind=member.canonicalPath.endsWith('/')?'DIRECTORY':source?'FILE':'PLATFORM_METADATA';
   assert.equal(member.kind,expectedKind,'ZIP_INTAKE_MEMBER_KIND_ORACLE: '+row.id+' '+member.canonicalPath);
   if(source){assert.equal(member.sha256,sha(source),'ZIP_INTAKE_MEMBER_HASH_ORACLE: '+row.id+' '+member.canonicalPath);assert.equal(member.byteSize,source.length);assert.equal(member.text,relative==='bin.dat'?undefined:source.toString('utf8'),'ZIP_INTAKE_MEMBER_TEXT_ORACLE: '+row.id+' '+member.canonicalPath);}
   else assert.equal(member.text,undefined,'ZIP_INTAKE_STRUCTURE_HAS_NO_TEXT_ORACLE: '+row.id+' '+member.canonicalPath);
  }
  const archiveUnit=unitsOf(id,'SUPPLIED_MATERIAL'),memberUnits=unitsOf(id,'SUPPLIED_ARCHIVE_MEMBER'),lineUnits=unitsOf(id,'SUPPLIED_ARCHIVE_MEMBER_CONTENT');
  assert.equal(archiveUnit.length,1);assert.equal(archiveUnit[0].unitizationBasis,'ZIP_MEMBERS_ENUMERATED','ZIP_INTAKE_ENUMERATION_ORACLE: '+row.id);
  sameData(memberUnits.map(unit=>unit.memberPath),listing.members.filter(member=>member.kind==='FILE').map(member=>member.canonicalPath),'ZIP_INTAKE_MEMBER_UNITS_ORACLE: '+row.id);
  sameData(memberUnits.map(unit=>JSON.parse(unit.rawValueText).sha256).sort(),Object.values(zipTree).map(sha).sort(),'ZIP_INTAKE_MEMBER_HASH_ORACLE: '+row.id);
  for(const [relative,lines] of [['a.txt',2],['sub/b.md',1],['bin.dat',0]]){const member=memberUnits.find(unit=>unit.memberPath===row.prefix+relative),own=lineUnits.filter(unit=>unit.memberIndex===member.memberIndex);assert.equal(own.length,lines,'ZIP_INTAKE_MEMBER_LINES_ORACLE: '+row.id+' '+relative);assert.equal(own.map(unit=>unit.rawValueText).join(''),lines?zipTree[relative].toString('utf8'):'');assert.ok(own.every(unit=>unit.sourceLocation.startsWith(member.sourceLocation+'#page=1&line=')));}
  rows.push({archive:row.id,tool:row.tool,status:listing.status,members:listing.members.length,fileMembers:memberUnits.length,lineUnits:lineUnits.length,structureEntries:listing.members.filter(member=>member.kind!=='FILE').length});
 }
 for(const [name,,code] of blocked){
  const id=idOf(name),listing=listings[id];
  assert.equal(listing?.status,'BLOCKED','ZIP_INTAKE_BLOCKED_ORACLE: '+name);assert.equal(listing.blockedCode,code,'ZIP_INTAKE_BLOCKED_CODE_ORACLE: '+name);sameData(listing.members,[],'ZIP_INTAKE_BLOCKED_ORACLE: a refused archive lists nothing.');
  assert.equal(unitsOf(id,'SUPPLIED_MATERIAL')[0].unitizationBasis,'ZIP_STRUCTURE_BLOCKED','ZIP_INTAKE_BLOCKED_ORACLE: '+name);assert.equal(unitsOf(id,'SUPPLIED_ARCHIVE_MEMBER').length,0);
  assert.ok(notices.some(message=>message.includes(`The ZIP ${name} was kept as one file, but its contents could not be listed (`)&&message.includes('An independent review will be requested for it.')),'ZIP_INTAKE_BLOCKED_NOTICE_ORACLE: '+name);
  rows.push({archive:name,status:'BLOCKED',blockedCode:code});
 }
 const nested=listings[idOf('nested.zip')];sameData(nested?.members?.map(member=>member.kind),['NESTED_ARCHIVE','FILE'],'ZIP_INTAKE_NESTED_ORACLE');sameData(unitsOf(idOf('nested.zip'),'SUPPLIED_ARCHIVE_MEMBER').map(unit=>unit.memberKind),['NESTED_ARCHIVE','FILE']);
 assert.equal(listings[idOf('wide.zip')]?.status,'ENUMERATED','ZIP_INTAKE_ZIP64_ORACLE: the shared decoder reads ZIP64 sizes and data descriptors.');
 assert.equal(listings[idOf('report.docx')],undefined,'ZIP_INTAKE_DOCUMENT_FORMAT_ORACLE');assert.equal(unitsOf(idOf('report.docx'),'SUPPLIED_MATERIAL')[0].unitizationBasis,'WHOLE_FILE_NO_MECHANICALLY_AVAILABLE_SUBDIVISION','ZIP_INTAKE_DOCUMENT_FORMAT_ORACLE');
 // A copy carries each listing bound to its copied archive; a listing not bound to the archive refuses the copy.
 const copied=await t.store.createProject({commandId:'SUPPLIED-ZIP-INTAKE-COPY',sourceJobId:saved.job.JOB_ID,expectedSourceSha256:saved.projectSha256}),copiedManifest=t.engine.intakeCoverageManifest(copied);
 assert.equal(copiedManifest.units.filter(unit=>unit.kind==='SUPPLIED_ARCHIVE_MEMBER').length,manifest.units.filter(unit=>unit.kind==='SUPPLIED_ARCHIVE_MEMBER').length,'ZIP_INTAKE_COPY_ORACLE');
 assert.equal(copiedManifest.units.filter(unit=>unit.kind==='SUPPLIED_ARCHIVE_MEMBER_CONTENT').length,manifest.units.filter(unit=>unit.kind==='SUPPLIED_ARCHIVE_MEMBER_CONTENT').length,'ZIP_INTAKE_COPY_ORACLE');
 const tampered=t.copy(saved);tampered.projectData.userEntered.suppliedArchiveMembers[idOf(enumerated[0].filename)].archiveSha256='0'.repeat(64);const rewritten=await t.store.writeProject(tampered,{expectedProjectRevision:saved.revision});
 await assert.rejects(()=>t.store.createProject({commandId:'SUPPLIED-ZIP-INTAKE-TAMPERED-COPY',sourceJobId:rewritten.job.JOB_ID,expectedSourceSha256:rewritten.projectSha256}),error=>error.code==='CLONE_SOURCE_FILE_INVALID'&&error.message==='A supplied input file is missing or corrupt. Restore the source from History or a verified backup before copying.','ZIP_INTAKE_COPY_BINDING_ORACLE');
 assert.equal(t.engine.intakeCoverageManifest(rewritten).units.some(unit=>unit.kind==='SUPPLIED_ARCHIVE_MEMBER'&&unit.artifactId===idOf(enumerated[0].filename)),false,'ZIP_INTAKE_LISTING_BINDING_ORACLE: a listing not bound to the stored archive is not used.');
 // Withdrawing an archive removes its listing and every member unit.
 const withdrawn=t.copy(saved),target=idOf(enumerated[0].filename);t.engine.withdrawStageOneSuppliedInput(withdrawn,{artifactId:target,reason:'Supplied by mistake.',operatorLabel:'ZIP_INTAKE_FIXTURE',confirmed:true});
 assert.equal(Object.hasOwn(withdrawn.projectData.userEntered.suppliedArchiveMembers,target),false,'ZIP_INTAKE_WITHDRAWAL_ORACLE');assert.equal(t.engine.intakeCoverageManifest(withdrawn).units.some(unit=>unit.artifactId===target),false,'ZIP_INTAKE_WITHDRAWAL_ORACLE');
 return rows;
}
const zipIntakeRows=await suppliedZipIntake(),zipIntakeFaultRows=[];
for(const [name,[,,,oracle]] of Object.entries(zipIntakeFaults)){
 await assert.rejects(()=>suppliedZipIntake(name),error=>String(error?.message).includes(oracle),'ZIP_INTAKE_INTENDED_SOURCE_FAULT_ORACLE: '+name);
 zipIntakeFaultRows.push({name,oracle,detected:true});
}
Object.assign(report,{suppliedZipIntake:'PASS',zipIntakeRows,zipIntakeFaults:zipIntakeFaultRows,iphoneCompressArchive:'NOT_AVAILABLE_IN_THIS_ENVIRONMENT'});
// Side ruling 2026-11-17 (ZIP member names): Finder Compress (ditto) and Info-ZIP write UTF-8 member names without
// general-purpose bit 11 or a 0x7075 Unicode-path extra. At Stage 01 intake such a name, when its bytes are valid UTF-8
// and not plain ASCII, is read as UTF-8 exactly as stored, so a member keeps the name the person gave it. A flagged
// name, a name with a Unicode-path extra and a name whose bytes are not UTF-8 keep their former reading, the returned-
// response path is unchanged, and an ASCII-only archive lists exactly as before. Archives are built here at test time
// in the two layouts and, on a Mac, also by the Mac's own ditto and zip; the fault restores the former reading.
const zipNameFaults={
 'unflagged-utf8-read-as-cp437':['project-store.js','const unflaggedUtf8=inboundZipUnflaggedUtf8(bytes,flags,extras,intake);if(unflaggedUtf8!==null)return unflaggedUtf8;','','ZIP_INTAKE_UNFLAGGED_UTF8_NAME_ORACLE']
};
const zipNameTree=[['café.txt','precomposed line\n'],['Résumé.txt','decomposed line\n'],['Shot 10.00.00 AM.txt','narrow space line\n']];
const zipNameExtra=(id,payload)=>{const out=Buffer.alloc(4+payload.length);out.writeUInt16LE(id);out.writeUInt16LE(payload.length,2);Buffer.from(payload).copy(out,4);return out;};
function zipNameArchives(){
 // ditto: flags 0x0008 with data descriptors and only the 0x5855 extra; Info-ZIP: flags 0x0000 with 0x5455 and 0x7875.
 const ux=zipNameExtra(0x5855,Buffer.alloc(8,1)),ut=zipNameExtra(0x5455,Buffer.from([1,0,0,0,0])),unix=zipNameExtra(0x7875,Buffer.from([1,4,0,0,0,0,4,0,0,0,0]));
 const ditto=zipFixture([{path:'pack/',bytes:'',flags:0,attributes:(0x41ed4000)>>>0,extra:ux,comment:''},...zipNameTree.map(([name,text])=>({path:'pack/'+name,bytes:text,method:8,descriptor:true,flags:8,attributes:(0x81a44000)>>>0,extra:ux,comment:''}))],{comment:''}).bytes;
 const infozip=zipFixture([{path:'pack/',bytes:'',flags:0,attributes:(0x41ed4000)>>>0,extra:Buffer.concat([ut,unix]),comment:''},...zipNameTree.map(([name,text])=>({path:'pack/'+name,bytes:text,method:8,flags:0,attributes:(0x81a44000)>>>0,extra:Buffer.concat([ut,unix]),comment:''}))],{comment:''}).bytes;
 const out=[{id:'hand-built-ditto-names',filename:'ditto-names.zip',bytes:ditto},{id:'hand-built-infozip-names',filename:'infozip-names.zip',bytes:infozip}];
 if(process.platform==='darwin'){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clrt-zip-names-'));
  try{
   for(const [name,text] of zipNameTree){fs.mkdirSync(path.join(root,'pack'),{recursive:true});fs.writeFileSync(path.join(root,'pack',name),text);}
   execFileSync('ditto',['-c','-k','--keepParent','pack',path.join(root,'ditto.zip')],{cwd:root,timeout:60000,killSignal:'SIGKILL',stdio:'ignore'});
   execFileSync('zip',['-q','-r','-X',path.join(root,'zip.zip'),'pack'],{cwd:root,timeout:60000,killSignal:'SIGKILL',stdio:'ignore'});
   out.push({id:'mac-ditto-names',filename:'mac-ditto-names.zip',bytes:fs.readFileSync(path.join(root,'ditto.zip'))},{id:'mac-zip-names',filename:'mac-zip-names.zip',bytes:fs.readFileSync(path.join(root,'zip.zip'))});
  }finally{fs.rmSync(root,{recursive:true,force:true});}
 }
 return out;
}
async function suppliedZipNames(fault=null){
 let options={};
 if(fault!==null){const [file,before,after]=zipNameFaults[fault],text=fs.readFileSync(file,'utf8');assert.equal(text.split(before).length,2,'ZIP_NAME_FAULT_ANCHOR: '+fault);options={sourceOverrides:{[file]:text.replace(before,after)}};}
 const t=projectStoreRuntime(options),project=await t.store.createProject({commandId:'SUPPLIED-ZIP-NAMES'}),notices=[];
 Object.assign(t.runtime,{current:project,engine:t.engine,core:t.core,projectStore:t.store,clone:t.copy,announce(message){notices.push(String(message));},render(){},recordMobileOperation:async()=>{},withStorageActivity:async(label,run)=>run(),reportActionFailure(error){throw typeof error==='string'?new Error(error):error;},persistReplacement:async next=>{t.runtime.current=await t.store.writeProject(next,{expectedProjectRevision:t.runtime.current.revision});}});
 vm.runInContext(app.slice(app.indexOf('const artifactIdFor='),app.indexOf('async function digestFile('))+'\nglobalThis.register=registerStageFiles;',t.runtime,{filename:'app-core.js:file-intake-zip-names'});
 const archives=zipNameArchives(),cp437=Buffer.from([0x70,0x61,0x63,0x6b,0x2f,0x63,0x61,0x66,0x82,0x2e,0x74,0x78,0x74]),utf8Name=Buffer.from('pack/café.txt'),hasher=t.runtime.closedLoopHash;
 const unicodePath=(nameBytes,alternate)=>{const crc=Buffer.alloc(4);crc.writeUInt32LE(fixtureCrc32(nameBytes));return zipNameExtra(0x7075,Buffer.concat([Buffer.from([1]),crc,Buffer.from(alternate)]));};
 const controls=[
  // [filename, archive bytes, expected status, expected raw member name or blocked code]
  ['flagged-utf8.zip',zipFixture([{path:'pack/café.txt',bytes:'x\n',flags:0x800,comment:''}],{comment:''}).bytes,'ENUMERATED','pack/café.txt'],
  ['cp437-with-unicode-path.zip',zipFixture([{path:'unused',nameBytes:cp437,bytes:'x\n',flags:0,extra:unicodePath(cp437,'pack/café.txt'),comment:''}],{comment:''}).bytes,'ENUMERATED','pack/café.txt'],
  ['utf8-bytes-with-unicode-path.zip',zipFixture([{path:'unused',nameBytes:utf8Name,bytes:'x\n',flags:0,extra:unicodePath(utf8Name,'pack/café.txt'),comment:''}],{comment:''}).bytes,'BLOCKED','INBOUND_ARCHIVE_INVALID'],
  ['true-cp437.zip',zipFixture([{path:'unused',nameBytes:cp437,bytes:'x\n',flags:0,comment:''}],{comment:''}).bytes,'ENUMERATED','pack/café.txt']
 ];
 await t.runtime.register([...archives.map(row=>new File([row.bytes],row.filename,{type:'application/zip'})),...controls.map(([name,bytes])=>new File([bytes],name,{type:''}))]);
 const saved=await t.store.readProject(project.job.JOB_ID),manifest=t.engine.intakeCoverageManifest(saved),listings=saved.projectData.userEntered.suppliedArchiveMembers||{},inputVersion=saved.job.CURRENT_INPUT_VERSION||'UNKNOWN',rows=[];
 const idOf=name=>t.engine.recordId(t.engine.records(saved,'artifacts').find(item=>t.engine.recordValue(item,'FILENAME')===name),'artifacts');
 for(const row of archives){
  const id=idOf(row.filename),listing=listings[id];
  assert.equal(listing?.status,'ENUMERATED','ZIP_INTAKE_UNFLAGGED_UTF8_NAME_ORACLE: '+row.id+' '+JSON.stringify(listing&&{status:listing.status,blockedCode:listing.blockedCode}));
  const files=listing.members.filter(member=>member.kind==='FILE');
  sameData(files.map(member=>member.rawFilename).sort(),zipNameTree.map(([name])=>'pack/'+name).sort(),'ZIP_INTAKE_UNFLAGGED_UTF8_NAME_ORACLE: '+row.id+' raw names');
  for(const [name,text] of zipNameTree){
   const raw='pack/'+name,canonical=hasher.normalizeFilename(raw,{allowPath:true}).canonicalPath,member=files.find(item=>item.rawFilename===raw);
   assert.equal(canonical,'pack/'+name.normalize('NFC'));
   assert.equal(member?.canonicalPath,canonical,'ZIP_INTAKE_UNFLAGGED_UTF8_NAME_ORACLE: '+row.id+' canonical path');
   assert.equal(member.sha256,sha(Buffer.from(text)));assert.equal(member.text,text);
   const unit=manifest.units.find(item=>item.kind==='SUPPLIED_ARCHIVE_MEMBER'&&item.artifactId===id&&item.memberIndex===member.index);
   assert.equal(unit?.label,`Member ${canonical} of ${row.filename}`,'ZIP_INTAKE_UNFLAGGED_UTF8_NAME_ORACLE: '+row.id+' unit label');
   const expectedRaw=JSON.stringify({archiveArtifactId:id,index:member.index,rawFilename:raw,canonicalPath:canonical,byteSize:Buffer.byteLength(text),sha256:sha(Buffer.from(text)),crc32:fixtureCrc32(Buffer.from(text)),compressionMethod:member.compressionMethod,kind:'FILE',unitizationBasis:'VERIFIED_UTF8_PHYSICAL_LINES',mechanicallyCountablePages:1}),sourceLocation=`artifact.${id}/member.${member.index}`;
   assert.equal(unit.rawValueText,expectedRaw,'ZIP_INTAKE_UNFLAGGED_UTF8_NAME_ORACLE: '+row.id+' member unit value');
   assert.equal(unit.unitId,`INPUT-UNIT-${hasher.sha256Value(t.copy({inputVersion,kind:'SUPPLIED_ARCHIVE_MEMBER',sourceLocation,rawValueSha256:hasher.sha256Value(expectedRaw)})).slice(0,20).toUpperCase()}`,'ZIP_INTAKE_UNFLAGGED_UTF8_NAME_ORACLE: '+row.id+' member unit ID');
   const line=manifest.units.filter(item=>item.kind==='SUPPLIED_ARCHIVE_MEMBER_CONTENT'&&item.artifactId===id&&item.memberIndex===member.index);
   sameData(line.map(item=>item.label),[`${row.filename} member ${canonical}, page 1, line 1`],'ZIP_INTAKE_UNFLAGGED_UTF8_NAME_ORACLE: '+row.id+' line unit label');
  }
  rows.push({archive:row.id,status:listing.status,fileMembers:files.length,names:files.map(member=>member.rawFilename)});
 }
 for(const [name,,status,expected] of controls){
  const listing=listings[idOf(name)];assert.equal(listing?.status,status,'ZIP_NAME_CONTROL_ORACLE: '+name);
  if(status==='ENUMERATED')assert.equal(listing.members[0].rawFilename,expected,'ZIP_NAME_CONTROL_ORACLE: '+name);else assert.equal(listing.blockedCode,expected,'ZIP_NAME_CONTROL_ORACLE: '+name);
  rows.push({archive:name,status,expected});
 }
 // The returned-response path keeps the CP437 reading of an unflagged name.
 assert.equal((await t.store.extractInboundArchive(new Blob([zipFixture([{path:'pack/caf\u00e9.txt',bytes:'x\n',flags:0,comment:''}],{comment:''}).bytes]))).members[0]?.rawFilename,'pack/caf├⌐.txt','ZIP_NAME_RESPONSE_PATH_UNCHANGED_ORACLE');
 return {t,rows};
}
const zipNameRun=await suppliedZipNames(),zipNameFaultRows=[];
for(const [name,[,,,oracle]] of Object.entries(zipNameFaults)){
 await assert.rejects(()=>suppliedZipNames(name),error=>String(error?.message).includes(oracle),'ZIP_NAME_INTENDED_SOURCE_FAULT_ORACLE: '+name);
 zipNameFaultRows.push({name,oracle,detected:true});
}
// An ASCII-only archive lists exactly as the former reading listed it, so its member units are unchanged.
{
 const former=projectStoreRuntime({sourceOverrides:{'project-store.js':fs.readFileSync('project-store.js','utf8').replace(zipNameFaults['unflagged-utf8-read-as-cp437'][1],'')}}),list=async(store,bytes)=>(await store.extractInboundArchive(new Blob([bytes]),{intake:true})).members.map(({blob,...member})=>member);
 for(const bytes of [handBuiltDittoArchive(),...toolArchives().map(row=>row.bytes)])sameData(await list(zipNameRun.t.store,bytes),await list(former.store,bytes),'ZIP_NAME_ASCII_UNCHANGED_ORACLE');
}
Object.assign(report,{zipNameDecoding:'PASS',zipNameRows:zipNameRun.rows,zipNameFaults:zipNameFaultRows});
// A listing stopped by the isolated reader itself (deadline or failure) stays BLOCKED with its code, and its notice
// names the way to get the archive listed: withdraw the file and attach it again. Other blocked reasons keep the
// reason-quoting notice checked above.
const zipReaderStopRows=[];
for(const [code,message] of [['INBOUND_ARCHIVE_WORKER_TIMEOUT','Isolated archive parsing timed out. The selected original and project are unchanged. Select the files separately or retry with a supported archive.'],['INBOUND_ARCHIVE_WORKER_FAILED','Isolated archive parser stopped.']]){
 const t=projectStoreRuntime(),project=await t.store.createProject({commandId:'SUPPLIED-ZIP-READER-STOPPED'}),notices=[];
 Object.assign(t.runtime,{current:project,engine:t.engine,core:t.core,projectStore:t.store,clone:t.copy,announce(text){notices.push(String(text));},render(){},recordMobileOperation:async()=>{},withStorageActivity:async()=>{throw Object.assign(new Error(message),{code,existingProjectsUnchanged:true});},reportActionFailure(error){throw typeof error==='string'?new Error(error):error;},persistReplacement:async next=>{t.runtime.current=await t.store.writeProject(next,{expectedProjectRevision:t.runtime.current.revision});}});
 vm.runInContext(app.slice(app.indexOf('const artifactIdFor='),app.indexOf('async function digestFile('))+'\nglobalThis.register=registerStageFiles;',t.runtime,{filename:'app-core.js:file-intake-zip-reader-stopped'});
 await t.runtime.register([new File([handBuiltDittoArchive()],'stopped.zip',{type:'application/zip'})]);
 const saved=await t.store.readProject(project.job.JOB_ID),listing=Object.values(saved.projectData.userEntered.suppliedArchiveMembers||{})[0];
 assert.equal(listing?.status,'BLOCKED','ZIP_INTAKE_READER_STOPPED_ORACLE: '+code);assert.equal(listing.blockedCode,code,'ZIP_INTAKE_READER_STOPPED_ORACLE: '+code);
 assert.ok(notices.includes('artifact bytes saved and verified The ZIP stopped.zip was kept as one file, but its contents could not be listed because the isolated reader timed out or stopped. An independent review will be requested for it. To go on, withdraw this file at Stage 01 and attach it again, or attach its files separately instead of as a ZIP.'),'ZIP_INTAKE_READER_STOPPED_NOTICE_ORACLE: '+code+' '+JSON.stringify(notices));
 zipReaderStopRows.push({code,status:listing.status,notice:'WITHDRAW_AND_ATTACH_AGAIN'});
}
Object.assign(report,{zipReaderStopped:'PASS',zipReaderStopRows});
console.log(JSON.stringify(report,null,2));
