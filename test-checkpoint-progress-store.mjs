import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {verifyRetainedRootContinuation} from './test-retained-root-continuation.mjs';
import {captureCheckpointProgressInputs} from './test-checkpoint-progress-inputs.mjs';
const inputSha256=captureCheckpointProgressInputs();
const caseFilter=['valid-two-warm-views','failed-save-cold-fallback','root-mutation-during-preparation','source-mutation-during-preparation','primitive-mutation-during-preparation','mutated-candidate-parts-before-commit','imported-root-damaged-before-commit'];
const started=performance.now(),positive=await verifyRetainedRootContinuation({caseFilter}),faults=[];
for(const [fault,caseId,oracle]of [['skip-retained-root-digest','imported-root-damaged-before-commit','RETAINED_ROOT_IMPORTED_DAMAGE_ORACLE'],['skip-preparation-requalification','root-mutation-during-preparation','Deferred warm validation cannot escape into ordinary commit']]){
 await assert.rejects(()=>verifyRetainedRootContinuation({fault,caseFilter:[caseId]}),error=>error.code==='ERR_ASSERTION'&&error.message.includes(oracle));faults.push({fault,caseId,oracle,detected:true});
}
const inputSha256After=captureCheckpointProgressInputs();assert.deepEqual(inputSha256After,inputSha256,'CHECKPOINT_PROGRESS_STORE_INPUTS_UNCHANGED');
console.log(JSON.stringify({status:'PASS',actualStore:true,mapCompletionBridge:true,nativeTimingProof:false,inputSha256,inputSha256After,positive,faults,elapsedMs:performance.now()-started,maxRSSBytes:process.resourceUsage().maxRSS*1024},null,2));
