import fs from 'node:fs';import vm from 'node:vm';import {projectStoreRuntime} from '../test-project-store-runtime.mjs';import {createStageOneIngestionFixture} from '../test-ingestion-context-reference.mjs';
const app=fs.readFileSync('app-core.js','utf8'),cases=[];
for(const [name,bytes]of [['bom',new Uint8Array([239,187,191,123,125])],['invalid-utf8',new Uint8Array([195,40])]]){
 const r=projectStoreRuntime(),f=await createStageOneIngestionFixture(r),messages=[];Object.assign(r.runtime,{current:f.p,projectStore:r.store,ingestion:r.ingestion,schema:r.runtime.closedLoopWorkflowSchema,responseActionFailure:null,runSelection:{},selectedOperation:()=> 'COMPLETE',responseAttemptPrompt:()=>f.prompt,reportResponseFailure:(message,error)=>messages.push({message,code:error?.code||null,detail:error?.message}),render(){}});
 vm.runInContext(app.slice(app.indexOf('async function responseFilePayload('),app.indexOf('async function prepareStageResponseFallback('))+'\nglobalThis.auditSelect=prepareStageResponseFile;',r.runtime);
 const file=new Blob([bytes],{type:'application/json'});Object.defineProperty(file,'name',{value:'response.json'});await r.runtime.auditSelect(file);
 const staged=[...r.rows.get('meta').entries()].filter(([key])=>key.startsWith('responseStaging:')).map(([key,row])=>({key,rejection:row.value.rejection||null,byteSize:row.value.byteSize,sha256:row.value.sha256}));const p=await r.store.readProject(f.p.job.JOB_ID);cases.push({name,messages,staged,rawResponses:p.projectData.rawResponses.length,validations:p.projectData.responseValidations.length,dispositions:p.projectData.responseDispositions.length});
}
console.log(JSON.stringify({m24:cases}));
