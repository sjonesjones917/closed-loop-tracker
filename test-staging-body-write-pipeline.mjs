import fs from 'node:fs';
import assert from 'node:assert/strict';

export const STAGING_BODY_OWNER_IMPORT="import {verifyStagingBodyWrite} from './test-staging-body-write.mjs';";
export const STAGING_BODY_OWNER_CALL='console.log(JSON.stringify({stagingBodyWrite:await verifyStagingBodyWrite()}));';
export function verifyStagingBodyPipeline(overrides={}){
 const owner=overrides.owner??fs.readFileSync('verify-operational-persistence.mjs','utf8'),conformance=overrides.conformance??fs.readFileSync('verify-conformance-regressions.mjs','utf8');
 assert.equal(owner.split(STAGING_BODY_OWNER_IMPORT).length,2,'STAGING_BODY_OWNER_IMPORT_ORACLE');
 assert.equal(owner.split(STAGING_BODY_OWNER_CALL).length,2,'STAGING_BODY_OWNER_CALL_ORACLE');
 for(const name of ['test-staging-body-write.mjs','test-staging-body-write-inverse.mjs','test-staging-body-write-pipeline.mjs'])assert(conformance.includes("'"+name+"'"),'STAGING_BODY_SOURCE_INVENTORY_ORACLE '+name);
 return{existingOperationalOwner:true,exactSingleInvocation:true,sourceInventory:true};
}
