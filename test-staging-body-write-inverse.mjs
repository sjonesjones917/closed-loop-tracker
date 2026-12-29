import assert from 'node:assert/strict';

// A counterfactual derived from the current candidate, not historical source.
// Only restore the redundant first body write and its original caller shape.
export function repeatedStagingBodySource(source){
 const replace=(before,after)=>{assert.equal(source.split(before).length,2,'STAGING_INVERSE_SINGLE_ANCHOR');source=source.replace(before,after);};
 replace('// Only stageResponseFile defers its first of two same-Blob body writes.\n// Its unchanged second call writes the sole body before this transaction commits.\nconst DEFER_RESPONSE_STAGING_BODY=Symbol();\nasync function sharedByteRecord(tx,row,writeMode){','async function sharedByteRecord(tx,row){');
 replace(' const bodyRow={...existing,key,value:{...existing?.value,sha256:reference.sha256,blob:stored},updatedAt:now()};\n if(writeMode!==DEFER_RESPONSE_STAGING_BODY)meta.put(bodyRow);',' meta.put({...existing,key,value:{...existing?.value,sha256:reference.sha256,blob:stored},updatedAt:now()});');
 replace("artifacts.put(await sharedByteRecord(tx,{artifactId,jobId:owner,blob:record.blob,filename:originalName,mediaType:claimedType,byteSize,sha256,lineage:{stage:stageNumber,role:'RAW_RESPONSE_RECOVERY',stagedResponse:stagingIdentity},createdAt:record.createdAt},DEFER_RESPONSE_STAGING_BODY));fault('during-response-staging-write');","await storeArtifactRow(tx,{artifactId,jobId:owner,blob:record.blob,filename:originalName,mediaType:claimedType,byteSize,sha256,lineage:{stage:stageNumber,role:'RAW_RESPONSE_RECOVERY',stagedResponse:stagingIdentity},createdAt:record.createdAt});fault('during-response-staging-write');");
 return source;
}
