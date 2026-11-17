import {runVerifier} from './verify-conformance-regressions.mjs';
import {VerifierInfrastructureError,isComponentInfrastructureFailure,fileFirstComponentFailure} from './test-file-first-components.mjs';
import assert from 'node:assert/strict';

// The finished-project expiry case of test-recoverable-history-expiry.mjs needs
// a complete 30-stage project, so it runs in its own owned process instead of
// verify-recoverable-history.mjs, whose callers grant that owner 120s.
// Its watchdog stays inside the default 20-minute suite allocation.
const controller=new AbortController(),cancel=()=>controller.abort();
process.on('SIGTERM',cancel);process.on('SIGINT',cancel);
const child=await runVerifier(process.execPath,['test-recoverable-history-expiry.mjs','--finished'],{timeout:15*60*1000,maxBuffer:16*1024*1024,signal:controller.signal});
process.removeListener('SIGTERM',cancel);process.removeListener('SIGINT',cancel);
if(controller.signal.aborted)throw new VerifierInfrastructureError('FINISHED_PROJECT_EXPIRY_CANCELLED');
if(isComponentInfrastructureFailure(child))throw fileFirstComponentFailure(child);
if(child.status!==0)throw fileFirstComponentFailure(child);
if(child.stderr)process.stderr.write(child.stderr);
const extra=JSON.parse(child.stdout);
assert.deepEqual(Object.keys(extra).sort(),['cases','negativeCasePopulation','verificationObservations'],'FINISHED_PROJECT_EXPIRY_COMPONENT_OUTPUT_ORACLE');
assert.equal(extra.cases.length,1,'FINISHED_PROJECT_EXPIRY_CASE_ORACLE');
assert.deepEqual(extra.verificationObservations.map(row=>row.checkId),['history.finished-expired-readiness-preserved'],'FINISHED_PROJECT_EXPIRY_OBSERVATION_ORACLE');
console.log(JSON.stringify({verifyFinishedProjectExpiry:'PASS',synthetic:true,environment:'Node VM; production store with the existing lifecycle transaction adapter',realIndexedDB:false,physicalDevice:false,cases:extra.cases,verificationObservations:extra.verificationObservations,negativeCasePopulation:extra.negativeCasePopulation},null,2));
