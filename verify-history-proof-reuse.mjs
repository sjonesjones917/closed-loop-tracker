// History root proofs (project-store.js, the one exception to "One-use
// retained computations, never a validation-success cache") are minted and used
// only in the storage worker. This owner runs the production store as the
// browser does: a page realm whose exportPackage/importPackage/writeProject/
// saveCheckpoint go through the production requestStoreWorker path to a
// storage-worker realm (project-store.js?storeWorker=1), both over one
// transaction-adapter database. In ONE proof-holding worker it applies each
// fault in place and requires the export's or import's outcome (code, message,
// issues, or the exact package bytes apart from exportedAt and the
// packageSha256 over it, or the imported project and History) to equal a fresh
// runtime's cold outcome over the same faulted store or bytes, including a
// validator change made after the first proof hit. It also requires that
// refused or tolerated versions never mint, that a reference proof always has
// its root's, that the normal write -> checkpoint flow proves every version,
// that the happy path really skips the decode of proven entries, that a
// same-session import uses Tier 2 proofs while a fresh-runtime import is cold
// and identical, that a lost or reloaded worker exports cold and correctly,
// that the page realm and worker-less runtimes hold no proofs, that the lazy
// first use reads no caller value across an await, that a command's watchdog
// runs only while it is the worker's current command, that an export whose
// final record may have committed reports an unconfirmed outcome, pins the
// measured History watchdog, and that in-session versions carry pairs derived
// under the custody their first checkpoint commit derives them under, never
// deciding a read (observed-custody). This module also holds the sections and faults
// of the two other History proof suites (HISTORY_PROOF_SUITES):
// verify-history-proof-import.mjs (an import's preparation of its prior
// project re-binds the local active checkpoint to its proofs and imports
// exactly as a fresh cold worker; digests an import computes once are reused
// only within one synchronous span or its own operation; the input checks)
// and verify-history-proof-restore.mjs (a proven root that no pair serves,
// and the active version's proven root, is restored and digested as cold,
// compared also with a cold page-realm store that holds no proof at all).
// Ledger and decode counts are observed by in-memory source instrumentation
// only; production files and exports are unchanged. Each intended fault runs
// only the sections that hold its oracle.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {gunzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';

const BUILD='HISTORY-PROOF-REUSE';
const PAGE_SCRIPT="const STORE_SCRIPT_URL=typeof document!=='undefined'?document.currentScript?.src:null;";
const LEDGER="const historyRootProofs=new Map(),historyPairProofs=new Map();";
const COLD_ROOT='({projectSha256:verifiedProjectSha256,workSha256:verifiedWorkSha256}=checkpointPairMatches(measuredPair,project)?measuredPair:historyProjectDigests(project));';
const SNAPSHOT_DECODE='const {payload,fileContents}=await readPackageJson(entry.blob,{spoolArtifacts:false}),{packageSha256,...body}=payload;';
const EXPORT_HIT='    historyProofUsed(operation,proof);\n    return {payload:';
const IMPORT_HIT='historyProofUsed(operation,proof);historyProofUsed(operation,pair);';
const RETAINED_HIT='historyProofUsed(local,proof);historyProofUsed(local,pair);';
const RECOVERY_DERIVED='if(currentDefinition&&unchangedVerifiedProject(staticIntegrity,project,staticIntegrity?.digest)){';
// The points of the prior's no-op preparation where a realm change is made
// mid-import: after its proofs were re-bound (or, cold, before its read) and
// after its verdict (proven, or read cold).
// The re-binding point is just before the verdict's last input and validator checks.
const RETAINED_REBOUND=['    const validators=new Set([proof.validators,pair.validators,'];
const RETAINED_COLD_READ='{const retained=await readRetainedCheckpoint(jobId,state.activeId,state,rootPreparation?.read,observedPairs&&unchangedView);';
const RETAINED_VERDICT='rootPreparation.verifiedContinuation=rootPreparation.read.retainedRoot;}}catch(error){';
// The start of the prior's retained-checkpoint read, proven or cold: after
// the preparation's own artifact-row check, before the re-binding re-reads
// the checkpoint's files (or the cold read reads them).
const RETAINED_START='    try{if(!importProofs||rootPreparation||!await provenRetainedCheckpoint(';
// The digests importPackage reuses within one synchronous span: where each
// is first computed and where it is reused.
const PACKAGE_DIGEST="if(body.recovery&&body.recovery.activeProjectSha256!==packageProjectDigest())throw storageError('Backup active project does not match its recovery version.','HISTORY_VERSION_MISMATCH');";
const PACKAGE_DIGEST_REUSE='viewRebased?null:packageProjectDigest());';
// The package project's canonical pass, the retained source's payload digest
// and the recovery check's project digest, each from that pass.
const PACKAGE_PASS='packageDigests=packageProjectDigestPair(project,packageDigestBaseline);}';
const SOURCE_PAYLOAD='const packagePayloadDigest=payload=>';
// The clone of a retained source's location (describeProjectSource), right
// before its payload digest.
const SOURCE_LOCATION='sourceLocation:clone(source.sourceLocation),parser:';
const PACKAGE_PASS_REUSE='const packageProjectDigest=()=>{const pass=packageDigestPass();return pass?(packageProjectSha256??=pass.projectSha256):projectSha256(project);};';
// The package-project-cache-unguarded-fallback mutant restores the ??= cache of
// the unguarded fallback; observed() instruments whichever variant is present.
const PACKAGE_PASS_REUSE_UNGUARDED='const packageProjectDigest=()=>packageProjectSha256??=packageDigestPass()?.projectSha256??projectSha256(project);';
// The end of the first work comparison, where the package project's work
// digest from the pass of its project digest is reused or computed.
const ACTIVE_WORK='?packageDigests.workSha256:historyWorkSha256(project));';
const ACTIVE_WORK_REUSE='?activeWorkMatches:historyWorkSha256(importedActive.project)===historyWorkSha256(project))){';
// The parts-list digests one proof operation holds, and the pair input check
// a Tier 2 hit shares with its root proof.
const PARTS_DIGEST='function historyPartsDigest(parts,operation=null,inputs=null){';
// The IMMUTABLE_HISTORY_CONFLICT check's parts digest: an operation's digest
// or a fresh one.
const CONFLICT_DIGEST='function historyConflictPartsDigest(parts,digests){';
// (or, in a mutant without the pair's input and validator checks, its presence check).
const PAIR_INPUTS=['if(!pair||!historyProofInputsCurrent(pair)||!historyProofValidatorsCurrent(operation,pair.validators))return null;','if(!pair)return null;'];
const PAIR_INPUTS_SHARED='    if(!(pair.natives===proof.natives&&pair.primitive===proof.primitive)&&!historyProofInputsCurrent(proof))return null;';
// Tier 1.5: a root restored under its root proof, and the point before its
// restore (proven or cold) where a realm change is made mid-import: after
// provenImportRoot bound the proof, before restoreHistoryProject. The point
// is reached in every History-loop restore of a root, in any realm, so that a
// cold page-realm store makes the same change at the same point.
const RESTORED_ROOT='recoveryBodyStaticIntegrity.set(project,verifiedProjectIntegrity(project,verifiedProjectSha256));historyProofUsed(importProofs,provenRoot);';
const RESTORE_POINT='      const provenRoot=importProofs&&!inspection&&!measuredPair?provenImportRoot(jobId,entry,importProofs):null;\n';
// importPackage's History loop: its span, and the start of each entry.
const HISTORY_LOOP='    try{for(const entry of incoming.entries){\n';
const HISTORY_LOOP_END='    }finally{if(digestHolder.scope)hash.disposeCanonicalDigestScope(digestHolder.scope);importDigestHolders.delete(verifiedParts);}';
const HISTORY_ENTRY='      previousRootId=rootId;\n';
// The captured-descriptor comparison of the input checks (capturedDescriptorMatches):
// the field count, the own field names, then each captured field's value.
const CAPTURED_FIELD_COUNT='  if(fields.length!==current.length)return false;\n';
const CAPTURED_FIELD_NAMES='  for(let index=0;index<fields.length;index++)if(current[index]!==fields[index])return false;\n';
const CAPTURED_FIELDS_COMPARED='  for(let index=0;index<fields.length;index++)if(!Object.is(before[fields[index]],after[fields[index]]))return false;\n';
// The package pass's natives check (digest-scope baseline and digest primitives).
const PACKAGE_PASS_NATIVES='function packageDigestNativesUnchanged(baseline){return Boolean(baseline)&&hash.canonicalDigestScopeMatches(baseline,null)&&rootDigestPrimitivesUnchanged(initialRootDigestPrimitives);}';
// The P1 re-binding's re-read of the checkpoint's files.
const RETAINED_FILES='    for(let index=0;index<proof.artifactBytes.length;index+=2){const file=await metaGet(historyFileKey(jobId,proof.artifactBytes[index]));';
// The mint's record, the baseline confirmed before it, and the checks after it.
const MINT_RECORD_BEFORE='    if(!packageDigestNativesUnchanged(nullRootDigestScope))return;\n    const record=';
const MINT_RECORD_AFTER='    if(!packageDigestNativesUnchanged(nullRootDigestScope)||!historyProofInputsCurrent(inputs))return;';
const MINT_CREDENTIAL='artifactsSha256:body.artifactManifestSha256,descriptorsSha256:historyDescriptorRowsSha256(body.artifacts),credential,viewChecked,';
// The decode's credential classification, which never throws, and the same
// classification allowed to throw.
const DECODED_CREDENTIAL_GUARDED='  try{\n    if(!packageDigestNativesUnchanged(nullRootDigestScope))return null;\n    const credential=containsCredentialSecret(payload);\n    return packageDigestNativesUnchanged(nullRootDigestScope)?credential:null;\n  }catch{return null;}\n';
const DECODED_CREDENTIAL_THROWING='  if(!packageDigestNativesUnchanged(nullRootDigestScope))return null;\n  const credential=containsCredentialSecret(payload);\n  return packageDigestNativesUnchanged(nullRootDigestScope)?credential:null;\n';
const EXPORT_ROUTE="  if(useStoreWorker())return requestStoreWorker('EXPORT_PACKAGE',[jobId,{passphrase,historyRecovery}]);\n";
// In-session History pairs: the derived and recovery-compatibility checks, the
// restricted derivation of a pair (observedPairDerivation, after its custody
// was chosen), and the custody selection of the observation and of History.
const DERIVED_CHECK='function derivedProjectIntegrityIssues(project,{verifyCachedProjection=true,projectionObservedAt=null,verifyProjection=true}={}){';
const COMPAT_CHECK='function assertRecoveryCompatibility(project){';
const OBSERVED_DERIVATION='const at=Date.now();if(staticReceipt)recoveryBodyStaticIntegrity.set(value,staticReceipt);';
const OBSERVATION_SELECTION='const artifactIds=projectCustodySelection(project,engine);';
const HISTORY_SELECTION='  return observedRecoveryCustody(project,projectCustodySelection(project),artifacts);';
// The import's step deriving its new revision: the overlay line, unchanged and
// first, then the imported value derived again under the application's
// observation of it (importObservedProjection); and that step with the overlay
// line alone.
const IMPORT_OVERLAY_STEP='  withVerifiedRecoveryCustody(activeArtifacts,()=>{next=recalculateChangedProjection(next,{sourceProjectSha256:manifest.projectSha256});assertProjectIntegrity(next);});\n';
const IMPORT_OBSERVED_STEP='  const importedValue=next;\n'+IMPORT_OVERLAY_STEP+'  next=importObservedProjection(importedValue,activeArtifacts,manifest.projectSha256)||next;\n';
// The in-session pair sites (fault edits): the first use's carry under the
// restricted custody and its derived check, the 'Previous project' pair, its
// verdict, the append decode's and the no-op read's options, the read's
// verdict, the private option's gate and the History selection's guard.
const FIRST_USE_CARRY='  const observed=observedWriteDerivation(saved.project,saved.artifacts,root.validators,derivation);\n';
const FIRST_USE_DERIVED='    else if(carried)firstUseDerivedPair(jobId,root,saved,derivation,inputs);\n';
const PREVIOUS_PAIR="      if(entryLabel==='Previous project')await proveHistoryPair(jobId,decoded,files,observedPairs);";
const PROVE_PAIR_VERDICT="    withVerifiedRecoveryCustody(artifacts,()=>assertRecoveryCompatibility(decoded.project));\n    // In-session History only: after that overlay check returned non-strict,\n    // the pair's verdict may come from the observation-restricted custody.\n    const strict=strictlyCompatibleRoots.has(decoded.project),observed=observedPairs&&!strict?observedPairDerivation(decoded.project,artifacts,validators,staticReceipt):null;\n";
const APPEND_PAIRS='rootBytes,null,observedPairs&&!rootPreparation);';
const RETAINED_READ_HEADER='async function readRetainedCheckpoint(jobId,checkpointId,state=null,rootRead=null,observedPairs=false){';
const PAIR_VERDICT='    const pairStaticReceipt=pairCheck&&observedPairs===true?recoveryBodyStaticIntegrity.get(body.project):undefined;\n    withVerifiedRecoveryCustody(artifacts,()=>assertRecoveryCompatibility(body.project));\n    if(pairCheck)pairCheck.strict=strictlyCompatibleRoots.has(body.project);\n';
const OBSERVED_PAIRS_GATE='  const observedPairs=HISTORY_ROOT_PROOFS&&sessionPairs===true&&!importProofs;';
const SELECTION_GUARD='  if(!(validators&&rootValidatorsUnchanged(validators)))return null;\n';
const SELECTION_CATCH='\n }catch{return null;/* The overlay outcome stands. */}\n}\n';
// The first use's validators (the certificate's, captured before its decode)
// and the restricted derivation's own refusal, kept from the read.
const FIRST_USE_VALIDATORS='  const validators=root.validators;if(!inputs||!validators||!rootValidatorsUnchanged(validators))return;\n  recoveryBodyStaticIntegrity.set(saved.project,';
const RESTRICTED_CHECK='try{observedCustody(()=>assertRecoveryCompatibility(value));}catch{/* The overlay outcome stands; nothing is minted strict. */}';
// Test hooks (observed()): the first use's overlay carry, and a checkpoint
// read's custody and source-binding checks.
const FIRST_USE_OVERLAY_CARRY='    if(carried&&writeDerivationReproduced(derivation,saved.artifacts))mintHistoryPairProof(';
const SOURCE_BINDINGS_CHECKED='assertPackageArtifactCustody(body.project,artifacts);await verifyOriginalSourceBindings(body.project,artifacts,verifiedSources);';
const PAIR_SOURCE_BINDINGS_CHECKED='assertPackageArtifactCustody(decoded.project,artifacts);await verifyOriginalSourceBindings(decoded.project,artifacts);';
// The measured watchdog (project-store.js HISTORY_WATCHDOG_MEASUREMENT),
// re-derived here from its stated arithmetic at the declared History limits.
export const HISTORY_WATCHDOG_PIN=Object.freeze({coldMsPerSnapshotMiB:3638,coldMsPerVersion:103,coldMsPerRestoredMiB:8834,transportMsPerFileMiB:129,hostedSlowdown:2,maxCompressedProjectMiB:512,maxCheckpoints:2048,maxRestoredProjectMiB:32768,maxRetainedFileMiB:1024});
export const HISTORY_WATCHDOG_MS=Math.ceil(HISTORY_WATCHDOG_PIN.hostedSlowdown*(HISTORY_WATCHDOG_PIN.coldMsPerSnapshotMiB*HISTORY_WATCHDOG_PIN.maxCompressedProjectMiB+HISTORY_WATCHDOG_PIN.coldMsPerVersion*HISTORY_WATCHDOG_PIN.maxCheckpoints+HISTORY_WATCHDOG_PIN.coldMsPerRestoredMiB*HISTORY_WATCHDOG_PIN.maxRestoredProjectMiB+HISTORY_WATCHDOG_PIN.transportMsPerFileMiB*HISTORY_WATCHDOG_PIN.maxRetainedFileMiB));
// The fully cold import rates measured on the production worker path for the
// shapes the bound must cover (ms per declared restored MiB, and per version
// for blank-project versions); the pinned rates cover each of them.
export const HISTORY_WATCHDOG_MEASURED_SHAPES=Object.freeze({restoredMiB:Object.freeze({'real-store-v2':122,'long-strings':135,'text-records':417,'integers':1116,'closing-integers':1099,'small-objects':1646,'zeros':3026,'empty-arrays':5770,'empty-objects':8834}),perVersion:Object.freeze({'blank-project-versions':103,'view-references':7})});
const replaceOnce=(source,before,after,label)=>{assert.equal(source.split(before).length,2,'HISTORY_PROOF_ANCHOR_ORACLE '+label);return source.replace(before,after);};
// The first of these anchors that the source holds, exactly once.
const insertBeforeFirst=(source,anchors,insert,label)=>{const anchor=anchors.find(text=>source.includes(text));assert.ok(anchor,'HISTORY_PROOF_ANCHOR_ORACLE '+label);return replaceOnce(source,anchor,insert+anchor,label);};
const insertAfterFirst=(source,anchors,insert,label)=>{const anchor=anchors.find(text=>source.includes(text));assert.ok(anchor,'HISTORY_PROOF_ANCHOR_ORACLE '+label);return replaceOnce(source,anchor,anchor+insert,label);};
const sha=value=>createHash('sha256').update(value).digest('hex');
const plain=value=>JSON.parse(JSON.stringify(value));

export const HISTORY_PROOF_SECTIONS=Object.freeze(['export','import','mid-operation','nested','permissive-writer','credential','watchdog','pair-descriptors','minting','realms','unconfirmed-export','input-capture','observed-custody','retained-checkpoint','digest-spans','input-checks','restored-roots','active-roots','restored-conflicts','restored-unbound']);
// The sections and their faults run as three suites, each one conformance
// child within its unchanged deadline: this file (export Tier 1, Tier 2
// import and the proof rules), verify-history-proof-import.mjs (the prior's
// active checkpoint re-bound in an import, the digests an import reuses and
// the input checks) and verify-history-proof-restore.mjs (Tier 1.5 and the
// active version restored under its proof). Every section belongs to one
// suite, and every implementation fault to the suite of its sections.
export const HISTORY_PROOF_SUITES=Object.freeze({
 'verify-history-proof-reuse.mjs':Object.freeze({marker:'historyProofReuse',sections:Object.freeze(['export','import','mid-operation','nested','permissive-writer','credential','watchdog','pair-descriptors','minting','realms','unconfirmed-export','input-capture','observed-custody'])}),
 'verify-history-proof-import.mjs':Object.freeze({marker:'historyProofImport',sections:Object.freeze(['retained-checkpoint','digest-spans','input-checks'])}),
 'verify-history-proof-restore.mjs':Object.freeze({marker:'historyProofRestore',sections:Object.freeze(['restored-roots','active-roots','restored-conflicts','restored-unbound'])})
});
// Implementation faults this owner must detect (each is an in-memory mutant),
// with the sections whose oracles detect it.
const fault=(sections,oracle,edits)=>({sections,oracle,apply:source=>edits.reduce((text,[before,after],index)=>replaceOnce(text,before,after,oracle+' fault edit '+index),source)});
export const HISTORY_PROOF_FAULTS=Object.freeze({
 // Export Tier 1.
 'skip-part-rehash':fault(['export'],'HISTORY_PROOF_EQUIVALENCE_ORACLE',[["    const file=await readFile(part.sha256),bytePrimitive=checkpointBytePrimitives(file?.blob);\n    if(!(file?.blob instanceof Blob)||file.blob.size!==part.byteSize||await historyBlobSha256(file.blob,verifiedByteDigests)!==part.sha256||!checkpointBytePrimitivesMatch(bytePrimitive))return false;","    const file=await readFile(part.sha256);if(!file)return false;"]]),
 // A proof that rereads every value part but no segment of a segmented root.
 'skip-segment-rehash':fault(['export'],'HISTORY_PROOF_EQUIVALENCE_ORACLE',[['  for(const part of historyPartFiles(parts)){','  for(const part of historyPartFiles({...parts,entries:parts.entries.filter(entry=>!entry.segments)})){']]),
 'skip-descriptor-match':fault(['export'],'HISTORY_PROOF_EQUIVALENCE_ORACLE',[["  if(proof.schema!==HISTORY_SCHEMA||proof.id!==entry.id||proof.bodyJobId!==String(jobId)||proof.projectSha256!==entry.projectSha256||proof.parentId!==entry.parentId||proof.label!==entry.label||proof.createdAt!==entry.createdAt||proof.activeStage!==Number(entry.stage)||!proof.artifactsArray)return false;","  if(proof.schema!==HISTORY_SCHEMA||proof.id!==entry.id)return false;"]]),
 'skip-native-check':fault(['export'],'HISTORY_PROOF_EQUIVALENCE_ORACLE',[['function historyProofNativesUnchanged(natives){','function historyProofNativesUnchanged(natives){return Boolean(natives);']]),
 'skip-validator-check':fault(['export'],'HISTORY_PROOF_EQUIVALENCE_ORACLE',[['  if(!operation.validators.has(validators))operation.validators.set(validators,rootValidatorsUnchanged(validators));','  if(!operation.validators.has(validators))operation.validators.set(validators,true);'],['  for(const [validators,current] of operation.validators)if(current&&!rootValidatorsUnchanged(validators))return false;\n','']]),
 'export-in-page':fault(['export'],'HISTORY_PROOF_HIT_ORACLE',[[EXPORT_ROUTE,'']]),
 // The normal flow proves its view references at their commit.
 'unproven-view-checkpoint-reference':fault(['realms'],'HISTORY_PROOF_MINT_ORACLE',[['verifiedRead);if(HISTORY_ROOT_PROOFS)await proveCommittedReferences(jobId,prepared);return checkpointId;}','verifiedRead);return checkpointId;}']]),
 'unproven-root-checkpoint-reference':fault(['export'],'HISTORY_PROOF_MINT_ORACLE',[['    if(HISTORY_ROOT_PROOFS)await proveCommittedReferences(jobId,prepared);\n    return checkpointId;','    return checkpointId;']]),
 'unproven-write-reference':fault(['export'],'HISTORY_PROOF_MINT_ORACLE',[['      if(HISTORY_ROOT_PROOFS)await proveCommittedReferences(projectIdentity(next),prepared.options.preparedHistory);\n','']]),
 // Mid-operation rechecks.
 'drop-export-recheck':fault(['mid-operation'],'HISTORY_PROOF_MID_OPERATION_ORACLE',[['    if(proofs&&!historyProofOperationCurrent(proofs))return exportPackage(jobId,{passphrase,historyRecovery,operationId,[COLD_HISTORY_VERIFICATION]:true});','']]),
 'drop-import-recheck':fault(['mid-operation'],'HISTORY_PROOF_MID_OPERATION_ORACLE',[['  if(proofs&&!historyProofOperationCurrent(proofs))return importPackage(suppliedBlob,{operationId,passphrase,pendingBackupImport,[COLD_HISTORY_VERIFICATION]:true});','']]),
 // Import Tier 2.
 'import-skip-facts-match':fault(['import'],'HISTORY_PROOF_IMPORT_EQUIVALENCE_ORACLE',[['if(!proof?.viewChecked||!historyProofInputsCurrent(proof)||!historyProofFactsMatch(proof,jobId,entry,operation)||','if(!proof?.viewChecked||!historyProofInputsCurrent(proof)||']]),
 'import-skip-artifact-rehash':fault(['import'],'HISTORY_PROOF_IMPORT_EQUIVALENCE_ORACLE',[['    for(let index=0;index<proof.artifactBytes.length;index+=2){const file=await readFile(','    for(let index=0;false;index+=2){const file=await readFile(']]),
 'import-skip-derived-carry-check':fault(['import'],'HISTORY_PROOF_TIER2_DERIVED_ORACLE',[['if(!validatedProjections.has(projectionKey)&&!(pair.derivedAt!==null&&Date.now()>=pair.derivedAt))return null;','if(false)return null;']]),
 'import-skip-pair-validators':fault(['import'],'HISTORY_PROOF_TIER2_PAIR_VALIDATORS_ORACLE',[['if(!pair||!historyProofInputsCurrent(pair)||!historyProofValidatorsCurrent(operation,pair.validators))return null;','if(!pair)return null;']]),
 'import-tier2-active-version':fault(['import'],'HISTORY_PROOF_TIER2_ACTIVE_ORACLE',[['}else if(proofs&&entry.id!==incoming.activeId&&(proven=','}else if(proofs&&(proven=']]),
 // Pair proofs keyed by normalized descriptors; refused versions keep proofs.
 'pair-normalized-key':fault(['pair-descriptors'],'HISTORY_PROOF_PAIR_DESCRIPTOR_ORACLE',[['const historyDescriptorRowsSha256=rows=>hash.sha256Value(rows.map(({blob,...descriptor})=>descriptor));','const historyDescriptorRowsSha256=rows=>historyArtifactsSha256(rows);']]),
 'keep-refused-proofs':fault(['pair-descriptors'],'HISTORY_PROOF_REFUSED_WITHDRAWN_ORACLE',[['    catch(error){withdrawHistoryProofs(jobId,entry,body);throw error;}','    catch(error){throw error;}']]),
 // Minting rules and the layers of the export check.
 'mint-legacy-tolerance':fault(['minting'],'HISTORY_PROOF_LEGACY_TOLERANCE_ORACLE',[['if(proofValidators&&recoveryBodyStaticIntegrity.get(project)?.project===project)proofBasis=','if(proofValidators)proofBasis=']]),
 'mint-reference-without-root':fault(['minting'],'HISTORY_PROOF_REFERENCE_ROOT_ORACLE',[["      if(!root||root.kind!=='root'||root.verifiedProjectSha256!==verifiedProjectSha256||root.verifiedWorkSha256!==verifiedWorkSha256)return;\n      validators=root.validators;","      validators=root?.validators||lastRootValidators;"]]),
 'facts-skip-project-reference':fault(['minting'],'HISTORY_PROOF_FACTS_LAYER_ORACLE',[["  if(proof.projectReferenceSha256!==hash.sha256Value(entry.projectReference||null)||Boolean(entry.projectReference)!==(proof.kind==='reference'))return false;\n",'']]),
 'export-reference-skip-root-binding':fault(['minting'],'HISTORY_PROOF_ROOT_BINDING_LAYER_ORACLE',[['      if(!base||!(base.project||base.proven)||base.snapshotSha256!==proof.rootSnapshotSha256||base.projectSha256!==entry.projectSha256||proof.workSha256&&proof.workSha256!==base.workSha256)return null;','      if(!base)return null;']]),
 'ledger-in-every-realm':fault(['realms'],'HISTORY_PROOF_REALM_ORACLE',[['const HISTORY_ROOT_PROOFS=STORE_WORKER&&!ARCHIVE_PARSER_WORKER;','const HISTORY_ROOT_PROOFS=true;']]),
 // Retained-version checks the other owners carry into proofs.
 'mint-certificate-unchecked':fault(['permissive-writer'],'HISTORY_PROOF_PERMISSIVE_WRITER_ORACLE',[['if(proofValidators&&digests.projectSha256===verifiedProjectSha256&&digests.workSha256===verifiedWorkSha256){assertProjectIntegrity(project,{verifyDerived:false});proofBasis','if(proofValidators){proofBasis']]),
 'ignore-proven-credential':fault(['credential'],'HISTORY_PROOF_CREDENTIAL_ORACLE',[['      if(proven)requiresEncryption=requiresEncryption||proven.credential;','      if(proven){}']]),
 // The mint's credential scanned in its record, after replaceable code that
 // received the decoded lineage ran (the inventory check's prompt-context hook).
 'mint-credential-from-body':fault(['credential'],'HISTORY_PROOF_CREDENTIAL_ORACLE',[[MINT_CREDENTIAL,MINT_CREDENTIAL.replace(',credential,',',credential:containsCredentialSecret(body),')]]),
 // The decode's credential scan without the baseline confirmed around it.
 'decoded-credential-unbracketed':fault(['credential'],'HISTORY_PROOF_CREDENTIAL_ORACLE',[['function decodedCredentialFact(payload){\n','function decodedCredentialFact(payload){return containsCredentialSecret(payload);\n']]),
 // The mint's record built without the baseline confirmed before and after it.
 'mint-record-unbracketed':fault(['credential'],'HISTORY_PROOF_MINT_FACTS_ORACLE',[[MINT_RECORD_BEFORE,'    const record='],[MINT_RECORD_AFTER,'    if(!historyProofInputsCurrent(inputs))return;']]),
 // The mint's inventory digest computed through clone's prompt-context hook
 // before its record (hook-calling facts first, then the guarded facts).
 'mint-calls-clone-hook':fault(['credential'],'HISTORY_PROOF_MINT_FACTS_ORACLE',[[MINT_RECORD_BEFORE,'    const inventorySha256=historyArtifactsSha256(body.artifacts);\n'+MINT_RECORD_BEFORE],[MINT_CREDENTIAL,MINT_CREDENTIAL.replace('artifactsSha256:body.artifactManifestSha256,','artifactsSha256:inventorySha256,')]]),
 // Worker transport: watchdogs, unconfirmed exports, captured inputs.
 'watchdog-armed-at-post':fault(['watchdog'],'HISTORY_PROOF_WATCHDOG_QUEUE_ORACLE',[['  const head=workerRequests.values().next().value;\n  if(!head||head.timer!==null)return;','  const head=[...workerRequests.values()].findLast(row=>row.timer===null);\n  if(!head)return;']]),
 'export-unconfirmed-claimed-unchanged':fault(['unconfirmed-export'],'HISTORY_PROOF_UNCONFIRMED_EXPORT_ORACLE',[['      if(receipt===undefined){pending.reject(Object.assign(error,{existingProjectsUnchanged:error?.existingProjectsUnchanged!==false}));return;}\n      await clearWorkerCommit(pending.operationId);pending.reject(Object.assign(error,{existingProjectsUnchanged:false}));','      pending.reject(Object.assign(error,{existingProjectsUnchanged:true}));']]),
 'export-receipt-unrecorded':fault(['unconfirmed-export'],'HISTORY_PROOF_UNCONFIRMED_EXPORT_ORACLE',[["value:exportRecord,updatedAt:now()});recordWorkerCommit(tx,operationId,project,project.projectSha256);await finished;return result;","value:exportRecord,updatedAt:now()});await finished;return result;"]]),
 'native-command-read-after-await':fault(['input-capture'],'HISTORY_PROOF_INPUT_CAPTURE_ORACLE',[[' assertNativeProductCommand(command);command=clone(command);if(pendingFirstUseRoot)await firstUsePendingWriteRoot();',' assertNativeProductCommand(command);await firstUsePendingWriteRoot();command=clone(command);']]),
 'write-first-use-unguarded':fault(['input-capture'],'HISTORY_PROOF_INPUT_CAPTURE_ORACLE',[["  if(useStoreWorker())return requestStoreWorker('WRITE_PROJECT',[project,options]);\n  if(pendingFirstUseRoot)await firstUsePendingWriteRoot();","  if(useStoreWorker())return requestStoreWorker('WRITE_PROJECT',[project,options]);\n  await firstUsePendingWriteRoot();"]]),
 // The prior's active checkpoint (provenRetainedCheckpoint).
 'retained-skip-derived-strict':fault(['retained-checkpoint'],'HISTORY_PROOF_RETAINED_EQUIVALENCE_ORACLE',[['||!historyProofValidatorsCurrent(local,pair.validators)||pair.derivedAt===null||!(Date.now()>=pair.derivedAt))return false;','||!historyProofValidatorsCurrent(local,pair.validators))return false;']]),
 'retained-without-pair':fault(['retained-checkpoint'],'HISTORY_PROOF_RETAINED_EQUIVALENCE_ORACLE',[['    const pair=historyPairProof(jobId,proof.projectSha256,proof.descriptorsSha256);\n    if(!pair||','    const pair=historyPairProof(jobId,proof.projectSha256,proof.descriptorsSha256)||{...proof,derivedAt:0};\n    if(!pair||']]),
 'retained-skip-snapshot-rehash':fault(['retained-checkpoint'],'HISTORY_PROOF_RETAINED_EQUIVALENCE_ORACLE',[['if(blob.size!==Number(item.byteSize)||saved.sha256!==item.sha256||await hash.sha256Bytes(blob)!==item.sha256)return false;','if(blob.size!==Number(item.byteSize)||saved.sha256!==item.sha256)return false;']]),
 'retained-skip-last-inputs':fault(['retained-checkpoint'],'HISTORY_PROOF_RETAINED_INPUTS_ORACLE',[['    if(!historyProofInputsCurrent(proof)||[...validators].some(capture=>!rootValidatorsUnchanged(capture)))return false;\n','']]),
 // The re-binding's validator checks answering the History loop's, and its
 // retained-parts and manifest checks dropped.
 'retained-shares-validator-memo':fault(['retained-checkpoint'],'HISTORY_PROOF_RETAINED_EQUIVALENCE_ORACLE',[['    const local={validators:new Map(),','    const local={validators:operation.validators,']]),
 'retained-skip-parts-retained':fault(['retained-checkpoint'],'HISTORY_PROOF_RETAINED_EQUIVALENCE_ORACLE',[["      if(Object.hasOwn(item,'projectPartsSha256'))assertHistoryPartsRetained(state,record.projectParts);\n",'']]),
 'retained-skip-manifest':fault(['retained-checkpoint'],'HISTORY_PROOF_RETAINED_EQUIVALENCE_ORACLE',[['    validateRecoveryManifest(state);\n    const byId=new Map(state.entries.map(entry=>[entry.id,entry])),entry=byId.get(checkpointId);','    const byId=new Map(state.entries.map(entry=>[entry.id,entry])),entry=byId.get(checkpointId);']]),
 // The re-binding re-reads none of the checkpoint's files.
 'retained-skip-file-rehash':fault(['retained-checkpoint'],'HISTORY_PROOF_RETAINED_EQUIVALENCE_ORACLE',[[RETAINED_FILES,RETAINED_FILES.replace('index<proof.artifactBytes.length','false')]]),
 // Digests reused within one synchronous span (importPackage).
 'package-pass-across-await':fault(['digest-spans'],'HISTORY_PROOF_DIGEST_SPAN_ORACLE',[['{recordProject:false,payloadSha256:packagePayloadDigest});','{recordProject:false,payloadSha256:packagePayloadDigest});await null;']]),
 'payload-digest-unguarded':fault(['digest-spans'],'HISTORY_PROOF_DIGEST_SPAN_ORACLE',[['payload===project&&packageDigestPass()&&projectDigestCoversValue(project)?','payload===project&&packageDigestPass()?']]),
 'package-work-unconfirmed-primitives':fault(['digest-spans'],'HISTORY_PROOF_DIGEST_SPAN_REUSE_ORACLE',[['packageDigests?.workSha256&&!viewRebased&&packageDigestNativesUnchanged(packageDigestBaseline)?packageDigests.workSha256:','packageDigests?.workSha256&&!viewRebased?packageDigests.workSha256:']]),
 // The package pass and its uses confirm the digest primitives only, not
 // the digest-scope native baseline (Set, Object, Array and their iterators).
 'package-pass-unconfirmed-natives':fault(['digest-spans'],'HISTORY_PROOF_DIGEST_SPAN_NATIVES_ORACLE',[[PACKAGE_PASS_NATIVES,'function packageDigestNativesUnchanged(baseline){return rootDigestPrimitivesUnchanged(initialRootDigestPrimitives);}']]),
 'digest-work-reused-across-await':fault(['digest-spans'],'HISTORY_PROOF_DIGEST_SPAN_ORACLE',[['if(importedActive&&(activatedExisting?activeWorkMatches:','if(importedActive&&(true?activeWorkMatches:']]),
 'parts-digests-shared-across-operations':fault(['digest-spans'],'HISTORY_PROOF_PARTS_DIGEST_ORACLE',[['function historyProofOperation(){return HISTORY_ROOT_PROOFS?{validators:new Map(),natives:new Set(),primitives:new Set(),hashedParts:new Map(),partsDigests:new WeakMap(),','const sharedPartsDigests=new WeakMap();function historyProofOperation(){return HISTORY_ROOT_PROOFS?{validators:new Map(),natives:new Set(),primitives:new Set(),hashedParts:new Map(),partsDigests:sharedPartsDigests,']]),
 'parts-digest-wrong-key':fault(['digest-spans'],'HISTORY_PROOF_PARTS_DIGEST_REUSE_ORACLE',[['  digests.set(parts,{digest,inputs,baselineConfirmed:before&&packageDigestNativesUnchanged(nullRootDigestScope)&&Object.isFrozen(parts)});','  digests.set(digests,{digest,inputs,baselineConfirmed:before&&packageDigestNativesUnchanged(nullRootDigestScope)&&Object.isFrozen(parts)});']]),
 // A list's digest stored for reuse without confirming the digest-scope native
 // baseline around its computation and reused ignoring that confirmation: a
 // self-undoing baseline-native change at an entry poisons a digest later
 // checks reuse.
 'parts-digest-skip-baseline':fault(['digest-spans'],'HISTORY_PROOF_PARTS_DIGEST_SWAP_ORACLE',[['  if(held!==undefined)return held.baselineConfirmed&&Object.isFrozen(parts)?held.digest:hash.sha256Value(parts);','  if(held!==undefined)return held.digest;'],['baselineConfirmed:before&&packageDigestNativesUnchanged(nullRootDigestScope)&&Object.isFrozen(parts)});','baselineConfirmed:true});']]),
 // The list is not frozen after it is digested: every reuse site's
 // Object.isFrozen gate then digests it afresh, so its held digest is never
 // served (the saving lost, the outcome unchanged).
 'parts-list-unfrozen':fault(['digest-spans'],'HISTORY_PROOF_PARTS_DIGEST_REUSE_ORACLE',[['  if(before)freezePartsListTree(parts);\n','']]),
 // The list not frozen and its digest still reused (the freeze and every
 // Object.isFrozen gate removed), so an in-place change across the awaits
 // before a reuse (foreign code that captured it) is reused stale.
 'parts-list-unfrozen-reused':fault(['digest-spans'],'HISTORY_PROOF_PARTS_DIGEST_SWAP_ORACLE',[['  if(before)freezePartsListTree(parts);\n',''],['  if(held!==undefined)return held.baselineConfirmed&&Object.isFrozen(parts)?held.digest:hash.sha256Value(parts);','  if(held!==undefined)return held.baselineConfirmed?held.digest:hash.sha256Value(parts);'],['baselineConfirmed:before&&packageDigestNativesUnchanged(nullRootDigestScope)&&Object.isFrozen(parts)});','baselineConfirmed:before&&packageDigestNativesUnchanged(nullRootDigestScope)});'],['  return held?.baselineConfirmed&&Object.isFrozen(parts)&&packageDigestNativesUnchanged(nullRootDigestScope)?held.digest:hash.sha256Value(parts);','  return held?.baselineConfirmed&&packageDigestNativesUnchanged(nullRootDigestScope)?held.digest:hash.sha256Value(parts);']]),
 // A memo that stores every list's digest and never serves one.
 'parts-digest-never-served':fault(['digest-spans'],'HISTORY_PROOF_PARTS_DIGEST_REUSE_ORACLE',[['baselineConfirmed:before&&packageDigestNativesUnchanged(nullRootDigestScope)&&Object.isFrozen(parts)});','baselineConfirmed:false});']]),
 // packageProjectDigest caches the unguarded projectSha256(project) fallback
 // across sites when the pass is unavailable, so bindRestoredCandidates stores a
 // digest a native changed at the recovery check instead of digesting afresh.
 'package-project-cache-unguarded-fallback':fault(['digest-spans'],'HISTORY_PROOF_DIGEST_SPAN_REUSE_ORACLE',[['const packageProjectDigest=()=>{const pass=packageDigestPass();return pass?(packageProjectSha256??=pass.projectSha256):projectSha256(project);};','const packageProjectDigest=()=>packageProjectSha256??=packageDigestPass()?.projectSha256??projectSha256(project);']]),
 // Tier 1.5: a proven root without a usable pair restored under its proof.
 // A fresh worker running this mutant skips its own pair checks alike: the
 // cold page-realm store's refusal detects it.
 'restored-root-skip-pair-check':fault(['restored-roots'],'HISTORY_PROOF_TIER15_EQUIVALENCE_ORACLE',[['    try{return await validateCheckpointArtifacts(jobId,body,readFile,verifiedByteDigests,validatedProjections,verifiedSources,rootContinuation&&body.project===rootContinuation.project,observedPairs);}','    try{return await validateCheckpointArtifacts(jobId,body,readFile,verifiedByteDigests,validatedProjections,verifiedSources,Boolean(importProofs)||rootContinuation&&body.project===rootContinuation.project,observedPairs);}']]),
 'restored-root-skip-last-inputs':fault(['restored-roots'],'HISTORY_PROOF_TIER15_INPUTS_ORACLE',[['      const provenInputs=Boolean(provenRoot)&&historyProofInputsCurrent(provenRoot)&&rootValidatorsUnchanged(provenRoot.validators);','      const provenInputs=Boolean(provenRoot);']]),
 // The decode's credential classification allowed to throw: a fresh worker
 // refuses a saved view nested deeper than the recursive scan reaches with the
 // scan's own error, before the read's own checks (DEEP_VIEW_CASES).
 'decoded-credential-uncaught':fault(['restored-roots'],'HISTORY_PROOF_TIER15_EQUIVALENCE_ORACLE',[[DECODED_CREDENTIAL_GUARDED,DECODED_CREDENTIAL_THROWING]]),
 // The restored value taken for the proven one without its digests (the
 // digest pass runs, its digests are not compared), and natives confirmed only
 // after the digest pass.
 'restored-root-unbound-value':fault(['restored-unbound'],'HISTORY_PROOF_TIER15_EQUIVALENCE_ORACLE',[['      if(provenInputs&&verifiedProjectSha256===provenRoot.verifiedProjectSha256&&verifiedWorkSha256===provenRoot.verifiedWorkSha256){\n','      if(provenInputs){verifiedProjectSha256=provenRoot.verifiedProjectSha256;verifiedWorkSha256=provenRoot.verifiedWorkSha256;\n']]),
 'restored-root-inputs-after-digest':fault(['restored-unbound'],'HISTORY_PROOF_TIER15_EQUIVALENCE_ORACLE',[['      const provenInputs=Boolean(provenRoot)&&historyProofInputsCurrent(provenRoot)&&rootValidatorsUnchanged(provenRoot.validators);\n      '+COLD_ROOT+'\n','      '+COLD_ROOT+'\n      const provenInputs=Boolean(provenRoot)&&historyProofInputsCurrent(provenRoot)&&rootValidatorsUnchanged(provenRoot.validators);\n']]),
 // rootValidatorsUnchanged confirms the digest primitives and the digest-scope
 // baseline only before its walk, not after it: a getter the walk runs that
 // changes a digest native and leaves it changed is not seen before the Tier 1.5
 // digest pass (nor before a mint's record). This mutant drops the after-walk
 // reconfirmation.
 'root-validators-skip-after-walk':fault(['restored-unbound'],'HISTORY_PROOF_TIER15_EQUIVALENCE_ORACLE',[['    // The walk\'s own code did not change a digest primitive or a digest-scope\n    // native and leave it changed.\n    if(!rootDigestPrimitivesUnchanged(validators.primitive)||globalThis.structuredClone!==validators.structuredClone||!hash.canonicalDigestScopeMatches(validators.scope,null))return false;\n    return true;','    return true;']]),
 // The conflict check takes an operation's parts digest without confirming
 // its natives in its own turn.
 'conflict-parts-digest-unconfirmed':fault(['restored-conflicts'],'HISTORY_PROOF_TIER15_EQUIVALENCE_ORACLE',[['  return held?.baselineConfirmed&&Object.isFrozen(parts)&&packageDigestNativesUnchanged(nullRootDigestScope)?held.digest:hash.sha256Value(parts);','  return held?held.digest:hash.sha256Value(parts);']]),
 // The active version (P2) restored under its root's proof.
 'active-root-decoded-cold':fault(['active-roots'],'HISTORY_PROOF_ACTIVE_HIT_ORACLE',[['validatedProjections,verifiedSources,null,null,null,proofs);','validatedProjections,verifiedSources,null,null,null,entry.id!==incoming.activeId?proofs:null);']]),
 // The input checks compare every field of a captured descriptor, as many
 // fields as it had and the same own field names, with the field names read
 // once at capture.
 'captured-fields-unread':fault(['input-checks'],'HISTORY_PROOF_INPUT_CHECK_ORACLE',[[CAPTURED_FIELDS_COMPARED,'']]),
 'captured-field-count-unread':fault(['input-checks'],'HISTORY_PROOF_INPUT_CHECK_ORACLE',[[CAPTURED_FIELD_COUNT,'']]),
 'captured-field-names-unread':fault(['input-checks'],'HISTORY_PROOF_INPUT_CHECK_ORACLE',[[CAPTURED_FIELD_NAMES,'']]),
 // In-session History pairs under the observed custody. A first use whose
 // write derivation the overlay does not reproduce carries it under that
 // overlay only (so mints nothing), or under the restricted custody before the
 // overlay check of the value returned (a refusal only that overlay raises is
 // then served at Tier 2, where a fresh import refuses).
 'observed-first-use-overlay':fault(['observed-custody'],'HISTORY_PROOF_OBSERVED_PAIR_ORACLE',[[FIRST_USE_CARRY,'  const observed=writeDerivationReproduced(derivation,saved.artifacts)?{at:derivation.at}:null;\n']]),
 'observed-first-use-skips-full-check':fault(['observed-custody'],'HISTORY_PROOF_OBSERVED_IMPORT_REFUSAL_ORACLE',[[FIRST_USE_DERIVED,"    else if(carried){const observed=observedWriteDerivation(saved.project,saved.artifacts,root.validators,derivation);if(observed)mintHistoryPairProof(jobId,root.projectSha256,saved.artifacts,{derived:'STRICT',derivedAt:observed.at,validators:root.validators,inputs});}\n"]]),
 // A 'Previous project' pair derived under the overlay only, or under the
 // restricted custody first (the overlay only when that is not strict).
 'observed-prove-pair-overlay':fault(['observed-custody'],'HISTORY_PROOF_OBSERVED_PAIR_ORACLE',[[PREVIOUS_PAIR,PREVIOUS_PAIR.replace('files,observedPairs);','files,false);')]]),
 'observed-prove-pair-skips-full-check':fault(['observed-custody'],'HISTORY_PROOF_OBSERVED_IMPORT_REFUSAL_ORACLE',[[PROVE_PAIR_VERDICT,'    const observed=observedPairs?observedPairDerivation(decoded.project,artifacts,validators,staticReceipt):null;if(!observed)withVerifiedRecoveryCustody(artifacts,()=>assertRecoveryCompatibility(decoded.project));\n    const strict=strictlyCompatibleRoots.has(decoded.project);\n']]),
 // A write's 'Previous project' decode, and a no-op save's read, mint under
 // the overlay only (withdrawing the commit's or the first use's pair).
 'observed-append-overlay':fault(['observed-custody'],'HISTORY_PROOF_OBSERVED_PAIR_ORACLE',[[APPEND_PAIRS,'rootBytes,null,false);']]),
 'observed-noop-overlay':fault(['observed-custody'],'HISTORY_PROOF_OBSERVED_PAIR_ORACLE',[[RETAINED_READ_HEADER,RETAINED_READ_HEADER.replace('observedPairs=false){','observedPairsArgument=false){const observedPairs=false;')]]),
 // Variant A: the restricted custody decides the read itself, as at the
 // commit, and the overlay runs only when it is not strict.
 'observed-pair-decides-read':fault(['observed-custody'],'HISTORY_PROOF_OBSERVED_REFUSAL_ORACLE',[[PAIR_VERDICT,"    {const chosen=pairCheck?.validators&&observedPairs?observedHistoryCustody(body.project,artifacts,pairCheck.validators):null;if(chosen){const staticReceipt=recoveryBodyStaticIntegrity.get(body.project);try{chosen(()=>assertRecoveryCompatibility(body.project));}catch{}if(!strictlyCompatibleRoots.has(body.project)&&staticReceipt)recoveryBodyStaticIntegrity.set(body.project,staticReceipt);}if(!strictlyCompatibleRoots.has(body.project))withVerifiedRecoveryCustody(artifacts,()=>assertRecoveryCompatibility(body.project));}\n    const pairStaticReceipt=undefined;\n    if(pairCheck)pairCheck.strict=strictlyCompatibleRoots.has(body.project);\n"]]),
 // The private in-session option ignored: every worker History read outside
 // an import's own proof operation (an import's fallback read of its prior
 // included) derives pairs under the restricted custody.
 'observed-pairs-in-import':fault(['observed-custody'],'HISTORY_PROOF_OBSERVED_COUNT_ORACLE',[[OBSERVED_PAIRS_GATE,'  const observedPairs=HISTORY_ROOT_PROOFS&&!importProofs;']]),
 // The History selection made without confirming the validators first, or
 // its error escaping to the read.
 'observed-selection-unguarded':fault(['observed-custody'],'HISTORY_PROOF_OBSERVED_GUARD_ORACLE',[[SELECTION_GUARD,'  if(!validators)return null;\n']]),
 'observed-selection-error-escapes':fault(['observed-custody'],'HISTORY_PROOF_OBSERVED_REFUSAL_ORACLE',[[' try{\n'+SELECTION_GUARD,' {\n'+SELECTION_GUARD],[HISTORY_SELECTION+SELECTION_CATCH,HISTORY_SELECTION+'\n }\n}\n']]),
 // A refusal only the restricted custody raises refuses the read (the
 // restricted derivation decides it), where a cold runtime accepts.
 'observed-restricted-refusal-decides-read':fault(['observed-custody'],'HISTORY_PROOF_OBSERVED_RESTRICTED_REFUSAL_ORACLE',[[RESTRICTED_CHECK,'observedCustody(()=>assertRecoveryCompatibility(value));']]),
 // The first use's strict pair minted under validators captured after its
 // decode, whose custody and source-binding checks ran under earlier ones.
 'observed-first-use-validators-after-decode':fault(['observed-custody'],'HISTORY_PROOF_OBSERVED_GUARD_ORACLE',[[FIRST_USE_VALIDATORS,'  const validators=inputs&&captureRootValidators(inputs.primitive);if(!validators)return;\n  if(rootValidatorsUnchanged(root.validators))recoveryBodyStaticIntegrity.set(saved.project,']]),
 // The imported revision derived under the overlay only (the import's
 // observed derivation of its value reverted): it records the superseded file
 // TRUE, contradicting the page's observation, and the page's activation
 // rewrites it as 'Readiness refreshed'.
 'observed-import-receipt-overlay':fault(['observed-custody'],'HISTORY_PROOF_OBSERVED_IMPORT_PROJECTION_ORACLE',[[IMPORT_OBSERVED_STEP,IMPORT_OVERLAY_STEP]]),
});

// Test-only observation (never a production export): the worker ledger, counts
// of cold root validations, snapshot decodes and proof hits, a hook on each
// hit, the package encoder (to re-encode edited backups), a shift of every
// pair proof's derivedAt (the worker's clock reading earlier than every
// derivation), the module-private checks for layer tests, and a hook right
// after a snapshot's decode (__onSnapshotDecoded).
export function observed(source){
 source=replaceOnce(source,LEDGER,LEDGER+`globalThis.__historyProofLedger={
  roots:()=>[...historyRootProofs.values()].flatMap(bucket=>[...bucket.values()]).map(proof=>({kind:proof.kind,jobId:proof.jobId,snapshotSha256:proof.snapshotSha256,id:proof.id,rootSnapshotSha256:proof.rootSnapshotSha256,verifiedProjectSha256:proof.verifiedProjectSha256,verifiedWorkSha256:proof.verifiedWorkSha256})),
  pairs:()=>[...historyPairProofs.values()].reduce((count,bucket)=>count+bucket.size,0),
  pairList:()=>[...historyPairProofs.values()].flatMap(bucket=>[...bucket.values()]).map(pair=>({projectSha256:pair.projectSha256,descriptorsSha256:pair.descriptorsSha256,derivedAt:pair.derivedAt})),
  dropPairs:()=>{for(const bucket of historyPairProofs.values())bucket.clear();},
  shiftPairDerivedAt:ms=>{for(const bucket of historyPairProofs.values())for(const [key,pair] of bucket)if(pair.derivedAt!==null)bucket.set(key,Object.freeze({...pair,derivedAt:pair.derivedAt+ms}));},
  internals:()=>({historyRootProof,historyProofFactsMatch,provenExportEntry,historyProofOperation,checkpointBytePrimitives,metaGet,snapshotKey,captureRootValidators,rootValidatorsUnchanged,initialRootDigestPrimitives,captureRootDigestPrimitives,rootDigestPrimitivesUnchanged,captureHistoryProofNatives,historyProofNativesUnchanged,checkpointBytePrimitivesMatch}),
  save:()=>({roots:new Map([...historyRootProofs].map(([job,bucket])=>[job,new Map(bucket)])),pairs:new Map([...historyPairProofs].map(([job,bucket])=>[job,new Map(bucket)]))}),
  restore:saved=>{historyRootProofs.clear();for(const [job,bucket] of saved.roots)historyRootProofs.set(job,new Map(bucket));historyPairProofs.clear();for(const [job,bucket] of saved.pairs)historyPairProofs.set(job,new Map(bucket));}};
 globalThis.__compressPackage=(body,fileContents)=>compressPackage(body,fileContents);`,'ledger');
 source=replaceOnce(source,COLD_ROOT,'if(globalThis.__historyCounts)globalThis.__historyCounts.coldRoots++;'+COLD_ROOT,'cold-root');
 source=replaceOnce(source,SNAPSHOT_DECODE,'if(globalThis.__historyCounts)globalThis.__historyCounts.decodes++;'+SNAPSHOT_DECODE+'globalThis.__onSnapshotDecoded?.(payload);','decode');
 source=replaceOnce(source,EXPORT_HIT,"    historyProofUsed(operation,proof);if(globalThis.__historyCounts)globalThis.__historyCounts.exportHits++;globalThis.__onProofHit?.('export');\n    return {payload:",'export-hit');
 source=replaceOnce(source,IMPORT_HIT,IMPORT_HIT+"if(globalThis.__historyCounts){globalThis.__historyCounts.importHits++;globalThis.__historyCounts.importHitIds.push(String(entry.id));}globalThis.__onProofHit?.('import');",'import-hit');
 source=insertBeforeFirst(source,RETAINED_REBOUND,"    globalThis.__onImportReuse?.('retained-rebound');\n",'retained-rebound');
 source=replaceOnce(source,RETAINED_HIT,RETAINED_HIT+"if(globalThis.__historyCounts)globalThis.__historyCounts.retainedHits++;",'retained-hit');
 source=replaceOnce(source,RETAINED_COLD_READ,"{globalThis.__onImportReuse?.('retained-rebound');const retained=await readRetainedCheckpoint(jobId,state.activeId,state,rootPreparation?.read,observedPairs&&unchangedView);",'retained-cold-read');
 // Each reuse records whether it ran in the span of the computation and
 // whether a fresh computation at the reuse equals the reused value.
 source=replaceOnce(source,PACKAGE_DIGEST,PACKAGE_DIGEST+"if(packageProjectSha256!==null)globalThis.__digestSpan?.open('package-project');",'package-digest');
 source=replaceOnce(source,PACKAGE_PASS,"packageDigests=packageProjectDigestPair(project,packageDigestBaseline);if(packageDigests){globalThis.__digestSpan?.open('source-payload');globalThis.__digestSpan?.open('package-pass');globalThis.__digestSpan?.open('package-work');}}",'package-pass');
 source=replaceOnce(source,SOURCE_PAYLOAD,"const packagePayloadDigest=payload=>{const value=packagePayloadDigestObserved(payload);if(value!==null)globalThis.__digestSpan?.use('source-payload',value,()=>hash.sha256Value(payload));return value;};const packagePayloadDigestObserved=payload=>",'source-payload');
 source=replaceOnce(source,SOURCE_LOCATION,"sourceLocation:(globalThis.__onImportReuse?.('source-location'),clone(source.sourceLocation)),parser:",'source-location');
 source=source.includes(PACKAGE_PASS_REUSE)
  ?replaceOnce(source,PACKAGE_PASS_REUSE,"const packageProjectDigest=()=>{const pass=packageDigestPass();if(packageProjectSha256===null&&pass)globalThis.__digestSpan?.use('package-pass',pass.projectSha256,()=>projectSha256(project));return pass?(packageProjectSha256??=pass.projectSha256):projectSha256(project);};",'package-pass-reuse')
  :replaceOnce(source,PACKAGE_PASS_REUSE_UNGUARDED,"const packageProjectDigest=()=>{if(packageProjectSha256===null&&packageDigestPass())globalThis.__digestSpan?.use('package-pass',packageDigestPass().projectSha256,()=>projectSha256(project));return packageProjectSha256??=packageDigestPass()?.projectSha256??projectSha256(project);};",'package-pass-reuse-unguarded');
 source=replaceOnce(source,PACKAGE_DIGEST_REUSE,"viewRebased?null:(packageProjectSha256!==null&&globalThis.__digestSpan?.use('package-project',packageProjectSha256,()=>projectSha256(project)),packageProjectDigest()));\nglobalThis.__digestSpan?.between?.();",'package-digest-reuse');
 source=replaceOnce(source,ACTIVE_WORK,"?(globalThis.__digestSpan?.use('package-work',packageDigests.workSha256,()=>historyWorkSha256(project)),packageDigests.workSha256):historyWorkSha256(project));globalThis.__digestSpan?.open('active-work');",'active-work');
 source=replaceOnce(source,ACTIVE_WORK_REUSE,"?(globalThis.__digestSpan?.use('active-work',activeWorkMatches,()=>historyWorkSha256(importedActive.project)===historyWorkSha256(project)),activeWorkMatches):historyWorkSha256(importedActive.project)===historyWorkSha256(project))){",'active-work-reuse');
 // Every call with an operation's digests reports that map, the digest it
 // returns, a fresh computation, whether it served the operation's held digest
 // (the list was held and the call digested nothing itself, whatever condition
 // decided it) and whether the list was held; a shared capture reports its
 // skipped check.
 source=replaceOnce(source,PARTS_DIGEST,"function historyPartsDigest(parts,operation=null,inputs=null){const digests=operation&&operation.partsDigests,held=Boolean(digests&&parts&&typeof parts==='object'&&digests.has(parts)),fresh=observedPartsDigests,value=historyPartsDigestObserved(parts,operation,inputs);if(digests)globalThis.__partsDigest?.(digests,parts,value,()=>hash.sha256Value(parts),held&&observedPartsDigests===fresh,held);return value;}\nlet observedPartsDigests=0;function observedPartsDigest(parts){observedPartsDigests++;return hash.sha256Value(parts);}\nfunction historyPartsDigestObserved(parts,operation=null,inputs=null){if(globalThis.__noPartsMemo&&operation&&parts&&typeof parts==='object')return hash.sha256Value(parts);",'parts-digest');
 source=freshDigestsCounted(source,'function historyPartsDigestObserved(','parts-digest-fresh');
 // The conflict check reports whether its own condition chose an operation's
 // held digest (the call digested nothing itself), and a fresh computation in
 // its own turn.
 source=replaceOnce(source,CONFLICT_DIGEST,"function historyConflictPartsDigest(parts,digests){const held=digests&&parts&&typeof parts==='object'?digests.get(parts):undefined,fresh=observedPartsDigests,value=historyConflictPartsDigestObserved(parts,digests);if(digests)globalThis.__conflictDigest?.(digests,value,()=>hash.sha256Value(parts),Boolean(held)&&observedPartsDigests===fresh);return value;}\nfunction historyConflictPartsDigestObserved(parts,digests){",'conflict-digest');
 source=freshDigestsCounted(source,'function historyConflictPartsDigestObserved(','conflict-digest-fresh');
 source=insertAfterFirst(source,PAIR_INPUTS,"globalThis.__digestSpan?.open('pair-inputs');",'pair-inputs');
 source=replaceOnce(source,PAIR_INPUTS_SHARED,"    if(pair.natives===proof.natives&&pair.primitive===proof.primitive)globalThis.__digestSpan?.use('pair-inputs',true,()=>historyProofInputsCurrent(proof));\n"+PAIR_INPUTS_SHARED,'pair-inputs-shared');
 source=replaceOnce(source,RESTORED_ROOT,RESTORED_ROOT+"if(globalThis.__historyCounts){globalThis.__historyCounts.restoredRoots++;globalThis.__historyCounts.restoredRootIds.push(String(entry.id));}",'restored-root');
 source=replaceOnce(source,RESTORE_POINT,RESTORE_POINT+"      if(globalThis.__historyLoop)globalThis.__onImportReuse?.('restore-rebound',String(entry.id));\n",'restore-point');
 source=replaceOnce(source,HISTORY_LOOP,"    globalThis.__historyLoop=(globalThis.__historyLoop||0)+1;\n"+HISTORY_LOOP,'history-loop');
 source=replaceOnce(source,HISTORY_LOOP_END,HISTORY_LOOP_END.replace('}finally{','}finally{globalThis.__historyLoop--;'),'history-loop-end');
 source=replaceOnce(source,HISTORY_ENTRY,HISTORY_ENTRY+"      globalThis.__onImportReuse?.('history-entry',String(entry.id));\n",'history-entry');
 source=replaceOnce(source,RETAINED_START,RETAINED_START.replace('try{','try{globalThis.__onImportReuse?.(\'retained-start\');'),'retained-start');
 source=replaceOnce(source,RETAINED_VERDICT,"rootPreparation.verifiedContinuation=rootPreparation.read.retainedRoot;}globalThis.__onImportReuse?.('retained-verdict');}catch(error){",'retained-verdict');
 // Test-only: a recovery-compatibility (derived) refusal of the versions a
 // predicate selects, raised where the derived check runs.
 source=replaceOnce(source,RECOVERY_DERIVED,"if(globalThis.__recoveryRefusal?.(project))throw Object.assign(storageError('Canonical project integrity validation failed: Injected recovery-compatibility refusal.','PROJECT_INTEGRITY_FAILED'),{issues:['Injected recovery-compatibility refusal.']});"+RECOVERY_DERIVED,'recovery-refusal');
 // In-session History pairs (observed-custody): every derived check and
 // recovery-compatibility check, every restricted (observed) derivation of a
 // pair, and every custody selection, the observation's and History's apart.
 // Test-only: a History selection error for the values a predicate selects,
 // raised at the History caller only (never in the observation itself).
 source=replaceOnce(source,DERIVED_CHECK,DERIVED_CHECK+'if(globalThis.__historyCounts)globalThis.__historyCounts.derived++;','derived-check');
 source=replaceOnce(source,COMPAT_CHECK,COMPAT_CHECK+'if(globalThis.__historyCounts)globalThis.__historyCounts.compat++;','compat-check');
 source=replaceOnce(source,OBSERVED_DERIVATION,'if(globalThis.__historyCounts)globalThis.__historyCounts.observedDerivations++;'+OBSERVED_DERIVATION,'observed-derivation');
 source=replaceOnce(source,OBSERVATION_SELECTION,'if(globalThis.__historyCounts)globalThis.__historyCounts.observationSelections++;'+OBSERVATION_SELECTION,'observation-selection');
 source=replaceOnce(source,HISTORY_SELECTION,"  if(globalThis.__historyCounts)globalThis.__historyCounts.historySelections++;if(globalThis.__selectionFault?.(project))throw new TypeError('Injected History selection fault.');\n"+HISTORY_SELECTION,'history-selection');
 // Test-only: the first use's overlay carry skipped (__skipFirstUseCarry), so
 // its derived check runs for a root the overlay derives strictly; and a hook
 // right after a checkpoint read's custody and source-binding checks, with
 // whether the read deferred its derived check (as the first use's decode),
 // and one after a 'Previous project' pair's (proveHistoryPair).
 source=replaceOnce(source,FIRST_USE_OVERLAY_CARRY,FIRST_USE_OVERLAY_CARRY.replace('carried&&','carried&&!globalThis.__skipFirstUseCarry&&'),'first-use-carry');
 source=replaceOnce(source,SOURCE_BINDINGS_CHECKED,SOURCE_BINDINGS_CHECKED+'globalThis.__afterSourceBindings?.(body.project,deferCompatibility);','source-bindings');
 source=replaceOnce(source,PAIR_SOURCE_BINDINGS_CHECKED,PAIR_SOURCE_BINDINGS_CHECKED+'globalThis.__afterPairSourceBindings?.(decoded.project);','pair-source-bindings');
 return source;
}
// Within one observed function (its header up to the closing brace of its
// definition), every fresh parts digest is counted (observedPartsDigest).
function freshDigestsCounted(source,header,label){
 const start=source.indexOf(header),end=source.indexOf('\n}\n',start);
 assert.ok(start>=0&&end>start&&source.indexOf(header,start+1)<0,'HISTORY_PROOF_ANCHOR_ORACLE '+label);
 const body=source.slice(start,end),counted=body.split('hash.sha256Value(parts)').join('observedPartsDigest(parts)');
 assert.ok(counted!==body,'HISTORY_PROOF_ANCHOR_ORACLE '+label+': no fresh digest to count');
 return source.slice(0,start)+counted+source.slice(end);
}
const counts=()=>({coldRoots:0,decodes:0,exportHits:0,importHits:0,importHitIds:[],retainedHits:0,restoredRoots:0,restoredRootIds:[],derived:0,compat:0,observedDerivations:0,historySelections:0,observationSelections:0});
const workerEnvironment=name=>({__historyCounts:counts(),location:{search:`?v=${name}&storeWorker=1&storeContext=${name}-PAGE`},URLSearchParams,importScripts(){},addEventListener(){},postMessage(){}});

// Page realm + storage-worker realm(s) over ONE database. Every message is a
// copy made in the receiving realm, delivered asynchronously. A lost worker is
// replaced by a new worker realm (empty ledger); a reload is a new pair.
// onWorker (settable) is applied to each new worker realm after its store loads.
export function browser(source,database=null,{environment={},onWorker=null}={}){
 const workers=[];let page=null;
 class StoreWorker{
  constructor(url){
   const target=new URL(String(url));assert.equal(target.searchParams.get('storeWorker'),'1','HISTORY_PROOF_WORKER_ORACLE');assert.equal(target.searchParams.get('v'),BUILD,'HISTORY_PROOF_WORKER_ORACLE');
   const listeners=[],port=this;
   this.realm=projectStoreRuntime({sourceOverrides:{'project-store.js':source},environment:{...environment,__historyCounts:counts(),location:{search:`?v=${BUILD}&storeWorker=1&storeContext=${BUILD}-PAGE`},URLSearchParams,importScripts(){},addEventListener(type,listener){if(type==='message')listeners.push(listener);},postMessage(message){const data=page.copy(message);setTimeout(()=>port.onmessage?.({data}),0);}}});
   this.listeners=listeners;shareRows(this.realm,rows);workers.push(this);result.onWorker?.(this.realm);
  }
  postMessage(message){const data=this.realm.copy(message);setTimeout(()=>{for(const listener of this.listeners)listener({data});},0);}
  terminate(){this.terminated=true;}
 }
 page=projectStoreRuntime({sourceOverrides:{'project-store.js':replaceOnce(source,PAGE_SCRIPT,'const STORE_SCRIPT_URL=globalThis.__storeScriptUrl;','page-script')},environment:{...environment,__historyCounts:counts(),Worker:StoreWorker,__storeScriptUrl:`https://closed-loop.invalid/project-store.js?v=${BUILD}`}});
 const rows=database||page.rows;if(database)shareRows(page,rows);
 const worker=()=>workers.at(-1);
 const result={page,store:page.store,rows,workers,worker,onWorker,ledger:()=>worker()?.realm.runtime.__historyProofLedger.roots()||[],counts:()=>worker().realm.runtime.__historyCounts,
  resetCounts(){for(const entry of workers)entry.realm.runtime.__historyCounts=counts();page.runtime.__historyCounts=counts();},
  // The production lost-worker path: the page drops and terminates this
  // worker; the next command starts a new one.
  loseWorker(){worker().onerror({message:'Synthetic storage worker loss.'});}};
 return result;
}
function shareRows(realm,rows){realm.rows.get=name=>rows.get(name);realm.rows.set=(name,value)=>rows.set(name,value);}
const copyRows=(rows,realm)=>new Map([...rows].map(([name,data])=>[name,new Map([...data].map(([key,value])=>[key,realm.copy(value)]))]));
// A fresh runtime (no worker, no proofs) over a copy of the same rows.
function coldCopy(rows,source,environment={}){const cold=projectStoreRuntime({...(source?{sourceOverrides:{'project-store.js':source}}:{}),environment:{__historyCounts:counts(),...environment}});for(const [name,data]of rows)cold.rows.set(name,new Map([...data].map(([key,value])=>[key,cold.copy(value)])));return cold;}
async function packageDigest(blob){
 if(!(blob instanceof Blob))return {blob:false};
 if(blob.type!=='application/gzip')return {type:blob.type,byteSize:blob.size};
 const body=JSON.parse(gunzipSync(Buffer.from(await blob.arrayBuffer())).toString('utf8'));assert.equal(typeof body.exportedAt,'string');assert.match(body.packageSha256,/^[a-f0-9]{64}$/);
 delete body.exportedAt;delete body.packageSha256;return {type:blob.type,bodySha256:sha(JSON.stringify(body)),checkpoints:body.recovery?.entries?.length||0};
}
const failure=error=>({ok:false,code:error?.code??null,message:String(error?.message||error),issues:Array.isArray(error?.issues)?[...error.issues]:null});
async function exportOutcome(store,jobId,options={}){
 try{return {ok:true,...await packageDigest(await store.exportPackage(jobId,options))};}
 catch(error){return failure(error);}
}
async function storeFile(r,next,{stage,filename,text,commandId}){
 const blob=new Blob([text],{type:'text/plain'}),sha256=await r.runtime.closedLoopHash.sha256Bytes(blob),jobId=next.job.JOB_ID;
 const artifactId=r.engine.allocateId(next,'artifacts',r.copy({commandId,targetSlot:'',parentId:'',idempotencyKey:'FILE_INTAKE',payload:{stage,filename,mediaType:'text/plain',byteSize:blob.size,sha256,lineage:{}}}));
 const row=r.copy({artifactId,jobId,filename,mediaType:'text/plain',byteSize:blob.size,sha256,lineage:{stage,role:'STAGE_FILE',logicalPath:filename},createdAt:new Date().toISOString()});row.blob=blob;
 const stored=await r.store.putArtifact({...row,expectedSha256:sha256});
 r.engine.registerArtifactBytesBatch(next,r.copy([{stage,artifactId:stored.artifactId,filename:stored.filename,mediaType:stored.mediaType,byteSize:stored.byteSize,sha256:stored.sha256,lineage:stored.lineage}]));
 return stored;
}
const retainedText=n=>'Exact retained History title '+n+' '+'independent retained content '.repeat(300);
// A record array that grows with each write (over 64 KiB, so in several
// segments): its roots are segmented (/2), and every closed segment is shared
// with the next root.
const retainedRecords=n=>({records:Array.from({length:800+60*n},(_,i)=>({id:'HISTORY-PROOF-RECORD-'+i,text:'Exact retained record '+i+' '+'.'.repeat(i%41)}))});
const SEGMENTED='closed-loop-recovery-project-parts/2';
// Roots with retained parts, view references, a root superseded without a
// checkpoint (lazy first use) and 'Previous project' references (new files).
export async function fixture(b){
 const {store,page}=b;
 let p=await store.createProject({commandId:'HISTORY-PROOF-REUSE'});const jobId=p.job.JOB_ID;
 const view=(n,name='Workflow')=>page.copy({activeStage:1,activeView:name,drafts:{'#exact':{value:'Exact draft '+n}},scrollX:0,scrollY:n});
 const write=async(n,file=null)=>{const next=store.clone(p);next.job.JOB_TITLE=retainedText(n);next.vendorExtension=page.copy(retainedRecords(n));if(file)await storeFile(page,next,{stage:1,filename:file+'.txt',text:'Exact Stage 1 file '+file+'.\n',commandId:'HISTORY-PROOF-REUSE-'+file});p=await store.writeProject(next,{expectedProjectRevision:p.revision});};
 const save=async n=>store.saveCheckpoint(jobId,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,view:view(n),label:'Saved view'});
 await write(1,'first');await save(1);await save(2);
 await write(2);                       // superseded without a checkpoint
 await write(3,'second');await save(3);
 // A file stored outside a write: the next checkpoint pairs the active root
 // with the changed inventory ('Previous project').
 {const next=store.clone(p);await storeFile(page,next,{stage:1,filename:'third.txt',text:'Exact Stage 1 file third.\n',commandId:'HISTORY-PROOF-REUSE-third'});}
 await save(4);
 await write(4);await save(5);
 const state=await store.metaGet('recovery:'+jobId);
 assert.ok(state.entries.some(entry=>entry.projectReference)&&state.entries.filter(entry=>!entry.projectReference).length>=4,'HISTORY_PROOF_FIXTURE_ORACLE: roots and view references');
 assert.ok(state.entries.some(entry=>Object.hasOwn(entry,'projectPartsSha256')),'HISTORY_PROOF_FIXTURE_ORACLE: state-form roots with retained parts');
 assert.ok(state.entries.some(entry=>entry.label==='Previous project'),'HISTORY_PROOF_FIXTURE_ORACLE: a Previous project version');
 const schemas=state.entries.filter(entry=>!entry.projectReference).map(entry=>b.rows.get('meta').get('recovery:'+jobId+':snapshot:'+entry.id).value.projectParts?.schema);
 assert.ok(schemas.filter(schema=>schema===SEGMENTED).length>=4&&schemas.some(schema=>schema!==SEGMENTED),'HISTORY_PROOF_FIXTURE_ORACLE: segmented (/2) roots beside a /1 root');
 return {jobId,project:p,state};
}
// One root with retained parts, its checkpoint, and a view reference.
async function smallFixture(b){
 const {store,page}=b;let p=await store.createProject({commandId:'HISTORY-PROOF-REUSE-SMALL'});const jobId=p.job.JOB_ID,initial=p;
 const next=store.clone(p);next.job.JOB_TITLE=retainedText('small');p=await store.writeProject(next,{expectedProjectRevision:p.revision});
 for(const scrollY of [1,2])await store.saveCheckpoint(jobId,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,view:page.copy({activeStage:1,activeView:'Workflow',drafts:{},scrollX:0,scrollY}),label:'Saved view'});
 return {jobId,project:p,initial};
}
const historyOf=(rows,jobId)=>rows.get('meta').get('recovery:'+jobId).value;
const snapshotRow=(rows,jobId,id)=>rows.get('meta').get('recovery:'+jobId+':snapshot:'+id);
const fileRow=(rows,jobId,sha256)=>rows.get('meta').get('recovery:'+jobId+':bytes:'+sha256);
function corrupt(blob){return new Blob([new Uint8Array(blob.size).fill(0x58)],{type:blob.type});}
const ledgerKeys=b=>b.ledger().map(proof=>proof.snapshotSha256).sort();
// Every reference proof is anchored on its root's proof with the same digests.
function assertReferencesRooted(ledger,label){
 const roots=new Map(ledger.filter(proof=>proof.kind==='root').map(proof=>[proof.jobId+':'+proof.snapshotSha256,proof]));
 for(const proof of ledger.filter(proof=>proof.kind==='reference')){
  const root=roots.get(proof.jobId+':'+proof.rootSnapshotSha256);
  assert.ok(root&&root.verifiedProjectSha256===proof.verifiedProjectSha256&&root.verifiedWorkSha256===proof.verifiedWorkSha256,'HISTORY_PROOF_REFERENCE_ROOT_ORACLE '+label+': a reference proof without its root proof');
 }
}
// Realm changes shared by the export and import matrices: malicious swaps
// change only what an earlier version decodes to (or validates to), so a cold
// operation refuses while the current project still verifies.
const swaps={
 textEncoder:t=>{const original=t.TextEncoder.prototype.encode;t.TextEncoder.prototype.encode=function(text){return original.call(this,typeof text==='string'?text.replace('History title 1 ','History title 9 '):text);};return ()=>{t.TextEncoder.prototype.encode=original;};},
 hashBytes:t=>{const original=t.closedLoopHash;t.closedLoopHash=Object.freeze({...original,sha256Bytes:async bytes=>original.sha256Bytes(bytes)});return ()=>{t.closedLoopHash=original;};},
 jsonParse:t=>{const original=t.JSON.parse;t.JSON.parse=function(text,reviver){const value=original.call(this,text,reviver);if(value==='Starting project')return 'Swapped label';if(value&&typeof value==='object'&&value.schema==='closed-loop-recovery/1'&&value.label==='Starting project')value.label='Swapped label';return value;};return ()=>{t.JSON.parse=original;};},
 jsonParseBenign:t=>{const original=t.JSON.parse;t.JSON.parse=function(text,reviver){return original.call(this,text,reviver);};return ()=>{t.JSON.parse=original;};},
 decompression:t=>{const original=t.DecompressionStream;t.DecompressionStream=class{constructor(format){const inner=new original(format);this.writable=inner.writable;this.readable=inner.readable.pipeThrough(new TransformStream({transform(chunk,controller){const bytes=Buffer.from(chunk),at=bytes.indexOf('"label":"Starting project"');if(at>=0)bytes.write('"label":"Starting projecT"',at);controller.enqueue(new Uint8Array(bytes));}}));}};return ()=>{t.DecompressionStream=original;};},
 decompressionBenign:t=>{const original=t.DecompressionStream;t.DecompressionStream=class extends original{};return ()=>{t.DecompressionStream=original;};},
 blobArrayBuffer:t=>{const original=t.Blob.prototype.arrayBuffer;t.Blob.prototype.arrayBuffer=function(){return original.call(this);};return ()=>{t.Blob.prototype.arrayBuffer=original;};},
 engineProperty:t=>{const original=t.closedLoopWorkflowEngine;t.closedLoopWorkflowEngine=Object.freeze({...original,projectionVersionNote:'changed validator graph'});return ()=>{t.closedLoopWorkflowEngine=original;};},
 schemaRefusesEarly:t=>{const original=t.closedLoopWorkflowSchema,shape=original.projectShapeIssues;t.closedLoopWorkflowSchema=Object.freeze({...original,projectShapeIssues:(project,collections)=>Number(project?.revision)<4?['Injected schema definition refuses an earlier version.',...shape(project,collections)]:shape(project,collections)});return ()=>{t.closedLoopWorkflowSchema=original;};},
 // Refuses every version and names its revision: which version a check
 // refuses first is visible in the message.
 schemaRefusesNamed:t=>{const original=t.closedLoopWorkflowSchema,shape=original.projectShapeIssues;t.closedLoopWorkflowSchema=Object.freeze({...original,projectShapeIssues:(project,collections)=>['Injected schema definition refuses revision '+Number(project?.revision)+'.',...shape(project,collections)]});return ()=>{t.closedLoopWorkflowSchema=original;};},
 // Changes only the canonical text of a History parts list ({"entries":[...).
 textEncoderParts:t=>{const original=t.TextEncoder.prototype.encode;t.TextEncoder.prototype.encode=function(text){return original.call(this,typeof text==='string'&&text.startsWith('{"entries":[')?'{"entries":[ '+text.slice(12):text);};return ()=>{t.TextEncoder.prototype.encode=original;};}
};
// Changes that undo themselves at their first use that alters a value, and
// count it: a JSON.parse string result, or a TextEncoder input, that starts
// with (or holds) from gets to in its place.
const onceSwaps={
 jsonParse:(from,to,counter)=>t=>{const original=t.JSON.parse;t.JSON.parse=function(text,reviver){const value=original.call(this,text,reviver);if(typeof value==='string'&&value.startsWith(from)){t.JSON.parse=original;counter.count++;return to+value.slice(from.length);}return value;};return ()=>{t.JSON.parse=original;};},
 textEncoder:(from,to,counter)=>t=>{const original=t.TextEncoder.prototype.encode;t.TextEncoder.prototype.encode=function(text){if(typeof text==='string'&&text.includes(from)){t.TextEncoder.prototype.encode=original;counter.count++;return original.call(this,text.replace(from,to));}return original.call(this,text);};return ()=>{t.TextEncoder.prototype.encode=original;};}
};

// Each export fault: apply in place (returning its undo), plus an optional
// realm change applied identically to the proof-holding worker and the cold runtime.
function exportFaultCases(jobId){
 const roots=rows=>historyOf(rows,jobId).entries.filter(entry=>!entry.projectReference),refs=rows=>historyOf(rows,jobId).entries.filter(entry=>entry.projectReference);
 const stateRoot=rows=>roots(rows).find(entry=>Object.hasOwn(entry,'projectPartsSha256'));
 const firstPart=rows=>snapshotRow(rows,jobId,stateRoot(rows).id).value.projectParts.entries[0];
 // A segment (not the first) of a segmented root's record array.
 const segmentedRoot=rows=>roots(rows).find(entry=>Object.hasOwn(entry,'projectPartsSha256')&&snapshotRow(rows,jobId,entry.id).value.projectParts.schema===SEGMENTED);
 const segment=rows=>snapshotRow(rows,jobId,segmentedRoot(rows).id).value.projectParts.entries.find(entry=>entry.segments&&entry.segments.length>1).segments[1];
 const edit=(select,field,value)=>rows=>{const entry=select(rows),before=Object.hasOwn(entry,field),prior=entry[field];entry[field]=typeof value==='function'?value(entry,rows):value;return ()=>{if(before)entry[field]=prior;else delete entry[field];};};
 const replaceBlob=(row)=>{const prior=row.value.blob;row.value.blob=corrupt(prior);return ()=>{row.value.blob=prior;};};
 const realm=apply=>({realm:apply});
 // Ordered so that each intended fault's detecting case comes early.
 return [
  ['validator-schema-definition',null,realm(swaps.schemaRefusesEarly)],
  ['swap-decompression-stream',null,realm(swaps.decompression)],
  ['snapshot-root-bytes',rows=>replaceBlob(snapshotRow(rows,jobId,stateRoot(rows).id))],
  ['snapshot-reference-bytes',rows=>replaceBlob(snapshotRow(rows,jobId,refs(rows)[0].id))],
  ['part-bytes',rows=>replaceBlob(fileRow(rows,jobId,firstPart(rows).sha256))],
  ['part-removed',rows=>{const key='recovery:'+jobId+':bytes:'+firstPart(rows).sha256,row=rows.get('meta').get(key);rows.get('meta').delete(key);return ()=>rows.get('meta').set(key,row);}],
  ['N1-state-form-digest',edit(stateRoot,'projectPartsSha256','f'.repeat(64))],
  ['N2-record-part-size',rows=>{const part=firstPart(rows),prior=part.byteSize;part.byteSize=prior+1;return ()=>{part.byteSize=prior;};}],
  ['N3-both-fields',rows=>{const entry=stateRoot(rows);entry.projectParts=structuredClone(snapshotRow(rows,jobId,entry.id).value.projectParts);return ()=>{delete entry.projectParts;};}],
  ['N3-reference-digest',edit(rows=>refs(rows)[0],'projectPartsSha256',(entry,rows)=>stateRoot(rows).projectPartsSha256)],
  ['N3-uppercase-digest',edit(stateRoot,'projectPartsSha256',entry=>entry.projectPartsSha256.toUpperCase())],
  ['N3-short-digest',edit(stateRoot,'projectPartsSha256',entry=>entry.projectPartsSha256.slice(1))],
  ['N4-unretained-part',rows=>{const state=historyOf(rows,jobId),part=firstPart(rows),files=state.files;state.files=Object.fromEntries(Object.entries(files).filter(([sha256])=>sha256!==part.sha256));state.retainedFileBytes-=files[part.sha256].byteSize;return ()=>{state.files=files;state.retainedFileBytes+=files[part.sha256].byteSize;};}],
  // A proven segmented root: its segments are re-hashed like parts.
  ['segment-bytes',rows=>replaceBlob(fileRow(rows,jobId,segment(rows).sha256))],
  ['segment-removed',rows=>{const key='recovery:'+jobId+':bytes:'+segment(rows).sha256,row=rows.get('meta').get(key);rows.get('meta').delete(key);return ()=>rows.get('meta').set(key,row);}],
  ['N2-record-segment-count',rows=>{const target=segment(rows),prior=target.count;target.count=prior+1;return ()=>{target.count=prior;};}],
  ['N4-unretained-segment',rows=>{const state=historyOf(rows,jobId),target=segment(rows),files=state.files;state.files=Object.fromEntries(Object.entries(files).filter(([sha256])=>sha256!==target.sha256));state.retainedFileBytes-=files[target.sha256].byteSize;return ()=>{state.files=files;state.retainedFileBytes+=files[target.sha256].byteSize;};}],
  // The declared canonical size binds the entry to its body like any field.
  ['entry-project-bytes',edit(stateRoot,'projectBytes',entry=>entry.projectBytes+1)],
  ['entry-parent',edit(rows=>roots(rows).at(-1),'parentId',(entry,rows)=>roots(rows)[0].id)],
  ['entry-label',edit(stateRoot,'label','Edited label')],
  ['entry-created-at',edit(stateRoot,'createdAt','2026-01-01T00:00:00.000Z')],
  ['entry-view-stage',edit(stateRoot,'stage',2)],
  ['entry-view-digest',edit(rows=>refs(rows)[0],'viewSha256','e'.repeat(64))],
  ['entry-project-reference',edit(rows=>refs(rows)[0],'projectReference',entry=>({...entry.projectReference,snapshotSha256:'d'.repeat(64)}))],
  ['entry-work-digest',edit(rows=>refs(rows)[0],'workSha256','c'.repeat(64))],
  ['record-label',rows=>{const row=snapshotRow(rows,jobId,stateRoot(rows).id).value,prior=row.label;row.label='Edited record label';return ()=>{row.label=prior;};}],
  ['record-parent',rows=>{const row=snapshotRow(rows,jobId,stateRoot(rows).id).value,prior=row.parentId;row.parentId=roots(rows).at(-1).id;return ()=>{row.parentId=prior;};}],
  ['stale-manifest-active',edit(rows=>historyOf(rows,jobId),'activeProjectSha256','b'.repeat(64))],
  ['stale-manifest-snapshot',edit(stateRoot,'sha256',(entry,rows)=>roots(rows).find(other=>other.id!==entry.id).sha256)],
  ['swap-text-encoder',null,realm(swaps.textEncoder)],
  ['swap-hash-sha256-bytes',null,realm(swaps.hashBytes)],
  ['swap-json-parse',null,realm(swaps.jsonParse)],
  ['swap-json-parse-benign',null,realm(swaps.jsonParseBenign)],
  ['swap-decompression-stream-benign',null,realm(swaps.decompressionBenign)],
  ['swap-blob-array-buffer',null,realm(swaps.blobArrayBuffer)],
  ['validator-engine-property',null,realm(swaps.engineProperty)],
  ['concurrent-generation-bump',null,{transaction:(rows)=>(names,mode)=>{if(mode==='readwrite'&&Array.isArray(names)&&names.length===2&&names.includes('projects')&&names.includes('meta')){const state=historyOf(rows,jobId);state.generation=Number(state.generation||0)+1;}}}]
 ];
}
// Applies one fault, exports in the proof-holding worker and in a fresh cold
// runtime over the same faulted rows, and returns both outcomes and counts.
async function compareExportFault(b,jobId,[id,apply,realm],source){
 const undo=apply?apply(b.rows):null,generation=historyOf(b.rows,jobId).generation;
 // Realm changes may touch natives shared by every realm of this process, so
 // each runtime's change is applied, used and undone in turn.
 const wrap=(runtime,rows)=>{if(!realm?.transaction)return null;const original=runtime.openStorageTransaction,hook=realm.transaction(rows);runtime.openStorageTransaction=async(names,mode)=>{hook(names,mode);return original(names,mode);};return ()=>{runtime.openStorageTransaction=original;};};
 const run=async(runtime,rows,store)=>{const undoRealm=realm?.realm?realm.realm(runtime):null,unwrap=wrap(runtime,rows);try{return await exportOutcome(store,jobId);}finally{unwrap?.();undoRealm?.();historyOf(rows,jobId).generation=generation;}};
 try{
  b.resetCounts();const before=ledgerKeys(b),proof=await run(b.worker().realm.runtime,b.rows,b.store),proofCounts={...b.counts()},after=ledgerKeys(b);
  const cold=coldCopy(b.rows,source),reference=await run(cold.runtime,cold.rows,cold.store);
  return {id,proof,reference,proofCounts,before,after};
 }finally{undo?.();}
}

// 1. Export Tier 1, from both proof-holding states: after the normal write ->
// checkpoint flow (which proves every root at its first use and every view
// reference at its commit), and after an export.
async function exportSection(context){
 const {source,production,emit,faultMode}=context;
 // An intended fault reruns only the first origin; the complete run covers both.
 for(const origin of faultMode?['write-checkpoint-flow']:['write-checkpoint-flow','after-export']){
  const b=browser(source),{jobId}=await fixture(b);
  if(origin==='after-export'){const first=await exportOutcome(b.store,jobId);assert.equal(first.ok,true,'HISTORY_PROOF_FIXTURE_ORACLE: the first export succeeds');}
  const entries=historyOf(b.rows,jobId).entries,ledger=b.ledger();
  assert.equal(ledger.filter(proof=>proof.kind==='root').length,entries.filter(entry=>!entry.projectReference).length,'HISTORY_PROOF_MINT_ORACLE '+origin+': every root is proven, including the root superseded without a checkpoint');
  assert.equal(ledger.length,entries.length,'HISTORY_PROOF_MINT_ORACLE '+origin+': every version is proven, view references at their checkpoint commit');
  assertReferencesRooted(ledger,origin);
  // Happy path: every proven entry skips its decode; bytes equal cold.
  b.resetCounts();const proven=await exportOutcome(b.store,jobId),hits={...b.counts()},cold=await exportOutcome(coldCopy(b.rows,production).store,jobId);
  assert.equal(proven.ok,true);assert.deepEqual(proven,cold,'HISTORY_PROOF_BYTES_ORACLE '+origin+': the proven export equals the cold export byte for byte apart from exportedAt');
  assert.equal(hits.coldRoots,0,'HISTORY_PROOF_HIT_ORACLE '+origin+': no proven root is validated again');
  assert.equal(hits.exportHits,entries.length,'HISTORY_PROOF_HIT_ORACLE '+origin+': every proven entry is a hit');
  assert.equal(hits.decodes,0,'HISTORY_PROOF_HIT_ORACLE '+origin+': no snapshot is decoded');
  emit('HISTORY-PROOF-HAPPY-'+origin,{entries:entries.length,proofs:ledger.length,exportHits:hits.exportHits,coldRoots:hits.coldRoots,decodes:hits.decodes,bytesEqualCold:true});
  for(const row of exportFaultCases(jobId)){
   const result=await compareExportFault(b,jobId,row,production);
   assert.deepEqual(result.proof,result.reference,'HISTORY_PROOF_EQUIVALENCE_ORACLE '+origin+' '+row[0]+': a proof-holding worker must export exactly as a fresh cold runtime');
   // Every version was proven before the fault: neither a refused nor a
   // re-verified export adds or loses a proof (re-verification re-mints the same keys).
   assert.deepEqual(result.after,result.before,'HISTORY_PROOF_REFUSED_NEVER_MINTS_ORACLE '+origin+' '+row[0]+': the ledger holds exactly the proofs it held before');
   emit('HISTORY-PROOF-FAULT-'+origin+'-'+row[0],{refused:!result.proof.ok,code:result.proof.code??null,coldFallback:result.proofCounts.decodes>0||result.proofCounts.coldRoots>0||!result.proof.ok});
  }
  assertReferencesRooted(b.ledger(),origin+' after the fault matrix');
  // The faults are undone: the same worker exports from its proofs again.
  b.resetCounts();const again=await exportOutcome(b.store,jobId);assert.deepEqual(again,proven,'HISTORY_PROOF_RESTORED_ORACLE '+origin);assert.equal(b.counts().coldRoots,0,'HISTORY_PROOF_RESTORED_ORACLE '+origin);
  // Export ran in the storage worker: the page realm never decoded History.
  assert.equal(b.page.runtime.__historyCounts.decodes,0,'HISTORY_PROOF_WORKER_ROUTING_ORACLE: export runs in the storage worker');
 }
}

// Backup editing for the import matrix: the gunzipped package body, each edit
// made on it, and the package re-encoded by the production encoder (so its
// packageSha256 is recomputed).
async function backupBody(blob){const body=JSON.parse(gunzipSync(Buffer.from(await blob.arrayBuffer())).toString('utf8'));delete body.packageSha256;return body;}
async function encodeBackup(realm,body){return (await realm.runtime.__compressPackage(realm.copy(body))).blob;}
async function snapshotMember(body,id){const member=body.artifacts.find(a=>a.archiveKind==='RECOVERY_SNAPSHOT'&&a.checkpointId===id);const snapshot=JSON.parse(gunzipSync(Buffer.from(member.base64,'base64')).toString('utf8'));delete snapshot.packageSha256;return {member,snapshot};}
async function setMemberBytes(realm,body,member,bytes,{filename=null,artifactId=null}={}){
 const old={artifactId:member.artifactId,sha256:member.sha256};const sha256=await realm.runtime.closedLoopHash.sha256Bytes(new Blob([bytes]));
 Object.assign(member,{sha256,byteSize:bytes.length,base64:Buffer.from(bytes).toString('base64'),...(filename?{filename}:{}),...(artifactId?{artifactId}:{})});
 const row=body.packageManifest.artifacts.find(a=>a.artifactId===old.artifactId);Object.assign(row,{artifactId:member.artifactId,filename:member.filename,byteSize:member.byteSize,sha256});
 return sha256;
}
function removeMember(body,predicate){const removed=body.artifacts.filter(predicate);body.artifacts=body.artifacts.filter(a=>!predicate(a));body.packageManifest.artifacts=body.packageManifest.artifacts.filter(a=>!removed.some(r=>r.artifactId===a.artifactId));body.packageManifest.artifactCount=body.artifacts.length;return removed;}
const activationWork=(b,project)=>{const activation=new Set(b.page.runtime.closedLoopWorkflowSchema.RECOVERY_SOURCE_REFERENCE_CONTRACT.activationFields);return JSON.stringify(Object.fromEntries(Object.entries(project).filter(([key])=>!activation.has(key)&&key!=='projectSha256')));};
// An import outcome: the refusal, or the imported work and the retained
// versions it holds (new versions are counted: their identities are random).
async function importOutcome(b,blob,jobId,ids){
 try{const project=await b.store.importPackage(blob),state=historyOf(b.rows,jobId);return {ok:true,revision:project.revision,work:activationWork(b,project),activeId:ids.includes(state.activeId)?state.activeId:'NEW-VERSION',versions:state.entries.length,retained:Array.from(state.entries,entry=>JSON.stringify(entry)).filter(text=>ids.some(id=>text.startsWith('{"id":'+JSON.stringify(id)+','))),stored:storedOutcome(b,jobId,ids)};}
 catch(error){return {...failure(error),stored:storedOutcome(b,jobId,ids)};}
}
// The stored state an import leaves: every project, artifact and metadata row
// (byte rows by key, size and record), with the values a fresh activation
// draws at random (its activation id, the activated project digest, a new
// version's id, time and snapshot bytes) replaced by their role, and the
// activated project checked against its own stored digest.
function storedOutcome(b,jobId,ids){
 const rows=b.rows,meta=rows.get('meta'),row=rows.get('projects').get(jobId),project=row?.project,state=meta.get('recovery:'+jobId)?.value;
 const activation=project?.historyActivationId??null,activated=row?.projectSha256??null,created=new Map((state?.entries||[]).filter(entry=>!ids.includes(entry.id)).map((entry,index)=>[entry.id,'NEW-VERSION-'+index]));
 const fresh=(state?.entries||[]).filter(entry=>created.has(entry.id));
 const replacer=(key,value)=>{
  if(value&&typeof value==='object'&&typeof value.arrayBuffer==='function'&&typeof value.size==='number')return {blobSize:value.size};
  if(['at','updatedAt','startedAt'].includes(key))return 'TIME';
  if(typeof value==='string'){if(activation&&value===activation)return 'ACTIVATION-ID';if(activated&&value===activated)return 'ACTIVATED-SHA256';if(created.has(value))return created.get(value);if(fresh.some(entry=>entry.sha256===value))return 'NEW-SNAPSHOT-SHA256';}
  return value;
 };
 const normal=value=>value===undefined?null:JSON.parse(JSON.stringify(value,replacer));
 const history=state?normal({...state,compressedProjectBytes:state.compressedProjectBytes-fresh.reduce((total,entry)=>total+entry.byteSize,0),entries:state.entries.map(entry=>created.has(entry.id)?{id:entry.id,parentId:entry.parentId,label:entry.label,stage:entry.stage,workSha256:entry.workSha256,viewSha256:entry.viewSha256,artifactManifestSha256:entry.artifactManifestSha256,projectReference:entry.projectReference||null}:entry)}):null;
 const metaRows=[...meta.keys()].sort().filter(key=>key!=='recovery:'+jobId&&![...created.keys()].some(id=>key.endsWith(':snapshot:'+id))).map(key=>[key,normal(meta.get(key)?.value)]);
 const artifacts=[...rows.get('artifacts').keys()].sort().map(key=>[key,normal(rows.get('artifacts').get(key))]);
 const projects=[...rows.get('projects').keys()].sort().map(key=>[key,normal(rows.get('projects').get(key))]);
 return {history,meta:metaRows,artifacts,projects,activatedDigestConsistent:row?row.projectSha256===b.store.projectSha256(b.page.copy(project)):null};
}

// 2. Import Tier 2 in the proof-holding worker after the minting export, each
// outcome compared with a fresh worker's cold import of the same bytes over a
// copy of the same store.
// The import fixture: the History fixture, then a file referenced only by
// earlier versions (retained, then removed), and the minting export.
async function importFixture(b){
 const {jobId}=await fixture(b);let p=await b.store.readProject(jobId);
 {const next=b.store.clone(p);await storeFile(b.page,next,{stage:1,filename:'retired.txt',text:'Exact Stage 1 file retired.\n',commandId:'HISTORY-PROOF-REUSE-retired'});}
 await b.store.saveCheckpoint(jobId,{expectedProjectRevision:p.revision,label:'Saved view',view:b.page.copy({activeStage:1,activeView:'Workflow',drafts:{},scrollX:0,scrollY:41})});
 const retired=(await b.store.listArtifacts(jobId)).find(row=>row.filename==='retired.txt');assert.ok(retired,'HISTORY_PROOF_IMPORT_FIXTURE_ORACLE: the retired file');
 await b.store.deleteArtifact(retired.artifactId,jobId);
 await b.store.saveCheckpoint(jobId,{expectedProjectRevision:p.revision,label:'Saved view',view:b.page.copy({activeStage:1,activeView:'Workflow',drafts:{},scrollX:0,scrollY:42})});
 assert.equal((await exportOutcome(b.store,jobId)).ok,true,'HISTORY_PROOF_IMPORT_FIXTURE_ORACLE: the minting export');
 const backup=await b.store.exportPackage(jobId),body=await backupBody(backup),recovery=body.recovery,ids=recovery.entries.map(entry=>entry.id),rootCount=recovery.entries.filter(entry=>!entry.projectReference).length;
 assert.ok(recovery.files[retired.sha256]&&body.artifacts.some(a=>a.archiveKind==='RECOVERY_BYTES'&&a.sha256===retired.sha256),'HISTORY_PROOF_IMPORT_FIXTURE_ORACLE: the retired file is a retained backup member');
 return {jobId,retired,backup,body,recovery,ids,rootCount};
}
async function importSection(context){
 const {source,production,emit}=context;
 const b=browser(source),{jobId,retired,backup,body,recovery,ids,rootCount}=await importFixture(b);
 // Every case starts from this same proof-holding state: the store's rows and
 // the worker's ledger after the minting export (an import commits, and a
 // refused version withdraws its proofs).
 const ledgerOf=()=>b.worker().realm.runtime.__historyProofLedger,holding={rows:copyRows(b.rows,b.page),ledger:ledgerOf().save()};
 const reset=()=>{for(const [name,data] of holding.rows)b.rows.set(name,new Map([...data].map(([key,value])=>[key,b.page.copy(value)])));ledgerOf().restore(holding.ledger);};
 const compare=async(label,blob,{realm=null,restore=true}={})=>{
  if(restore)reset();
  const before=copyRows(b.rows,b.page),undo=realm?realm(b.worker().realm.runtime):null;
  try{
   b.resetCounts();const same=await importOutcome(b,blob,jobId,ids),sameCounts={...b.counts(),importHitIds:[...b.counts().importHitIds]};
   // The active version is always decoded: its value is the source reference.
   assert.ok(!sameCounts.importHitIds.includes(recovery.activeId),'HISTORY_PROOF_TIER2_ACTIVE_ORACLE '+label+': the active version took a Tier 2 hit');
   const fresh=browser(source,before,{onWorker:realm?runtime=>{realm(runtime.runtime);}:null});fresh.resetCounts();const other=await importOutcome(fresh,blob,jobId,ids),freshCounts={...fresh.counts()};
   assert.equal(fresh.workers.length,1,'HISTORY_PROOF_TIER2_ORACLE: the fresh import ran in its own new worker');
   assert.deepEqual(same,other,'HISTORY_PROOF_IMPORT_EQUIVALENCE_ORACLE '+label+': a proof-holding worker must import exactly as a fresh cold worker');
   return {same,sameCounts,freshCounts};
  }finally{undo?.();}
 };
 // Same-session import of the just-exported backup.
 const happy=await compare('same-session',backup);
 assert.equal(happy.same.ok,true,'HISTORY_PROOF_IMPORT_ORACLE: the same-session import succeeds');
 assert.ok(happy.sameCounts.importHits>0,'HISTORY_PROOF_TIER2_ORACLE: the same-session import uses Tier 2 proofs');
 // A fresh worker starts with no proofs; only versions it decodes cold in this
 // same import can be carried within it.
 assert.ok(happy.freshCounts.importHits<happy.sameCounts.importHits,'HISTORY_PROOF_TIER2_ORACLE: a fresh worker imports cold');
 assert.ok(happy.sameCounts.coldRoots<happy.freshCounts.coldRoots,'HISTORY_PROOF_TIER2_ORACLE: proven versions are not decoded again');
 // Tier 2 serves segmented (/2) roots: their proofs reread every segment.
 const segmentedHits=happy.sameCounts.importHitIds.filter(id=>recovery.entries.some(entry=>entry.id===id&&!entry.projectReference&&entry.projectParts?.schema===SEGMENTED)).length;
 assert.ok(segmentedHits>0,'HISTORY_PROOF_TIER2_ORACLE: the same-session import serves a segmented root from its proof');
 emit('HISTORY-PROOF-IMPORT-TIER2',{importHits:happy.sameCounts.importHits,segmentedHits,coldRoots:happy.sameCounts.coldRoots,freshColdRoots:happy.freshCounts.coldRoots,identical:true});
 // Byte and descriptor faults in the backup, packageSha256 recomputed.
 const target=recovery.entries.find(entry=>!entry.projectReference&&entry.id!==recovery.activeId&&entry.projectParts?.schema===SEGMENTED),reference=recovery.entries.find(entry=>entry.projectReference&&entry.id!==recovery.activeId);
 const edited=async edit=>{const copy=plain(body);await edit(copy);return encodeBackup(b.worker().realm,copy);};
 const editEntry=(id,field,value)=>copy=>{copy.recovery.entries.find(entry=>entry.id===id)[field]=value;};
 // The cases whose comparison detects an intended fault come first.
 const cases=[
  // Only earlier versions reference this file: a Tier 2 hit that skipped its
  // bytes would import what a cold import refuses.
  ['retired-file-removed',async copy=>{removeMember(copy,a=>a.archiveKind==='RECOVERY_BYTES'&&a.sha256===retired.sha256);copy.recovery.retainedFileBytes-=copy.recovery.files[retired.sha256].byteSize;delete copy.recovery.files[retired.sha256];}],
  ['manifest-label',editEntry(target.id,'label','Edited backup label')],
  ['manifest-created-at',editEntry(target.id,'createdAt','2026-01-01T00:00:00.000Z')],
  ['manifest-stage',editEntry(target.id,'stage',2)],
  ['manifest-reference-label',editEntry(reference.id,'label','Edited backup label')],
  ['manifest-reference-view-digest',editEntry(reference.id,'viewSha256','e'.repeat(64))],
  ['snapshot-member-bytes',async copy=>{const {member,snapshot}=await snapshotMember(copy,target.id);snapshot.view={...snapshot.view,scrollY:999};const bytes=Buffer.from(await (await encodeBackup(b.worker().realm,snapshot)).arrayBuffer());const entry=copy.recovery.entries.find(row=>row.id===target.id);copy.recovery.compressedProjectBytes+=bytes.length-entry.byteSize;entry.sha256=await setMemberBytes(b.worker().realm,copy,member,bytes);entry.byteSize=bytes.length;}],
  // A changed part or segment member changes its digest, so its version's
  // descriptor no longer matches any proof: manifest validation and the
  // member digests refuse it cold. A proof's reread of the archived files is
  // defense in depth on import; the export matrix detects a proof that skips
  // it (skip-part-rehash, skip-segment-rehash).
  ['part-member-bytes',async copy=>{const entry=copy.recovery.entries.find(row=>row.id===target.id),part=entry.projectParts.entries[0],member=copy.artifacts.find(a=>a.archiveKind==='RECOVERY_BYTES'&&a.sha256===part.sha256),bytes=Buffer.concat([Buffer.from(member.base64,'base64'),Buffer.from(' ')]);const info=copy.recovery.files[part.sha256];delete copy.recovery.files[part.sha256];const sha256=await setMemberBytes(b.worker().realm,copy,member,bytes);member.filename=sha256+'.bin';member.artifactId='RECOVERY-BYTES-'+sha256;const row=copy.packageManifest.artifacts.find(a=>a.sha256===sha256);Object.assign(row,{artifactId:member.artifactId,filename:member.filename});copy.recovery.files[sha256]={...info,byteSize:bytes.length};copy.recovery.retainedFileBytes+=bytes.length-info.byteSize;part.sha256=sha256;part.byteSize=bytes.length;}],
  ['segment-member-bytes',async copy=>{const entry=copy.recovery.entries.find(row=>row.id===target.id),part=entry.projectParts.entries.find(row=>row.segments&&row.segments.length>1).segments[1],member=copy.artifacts.find(a=>a.archiveKind==='RECOVERY_BYTES'&&a.sha256===part.sha256),bytes=Buffer.concat([Buffer.from(member.base64,'base64'),Buffer.from(' ')]);const info=copy.recovery.files[part.sha256];delete copy.recovery.files[part.sha256];const sha256=await setMemberBytes(b.worker().realm,copy,member,bytes);member.filename=sha256+'.bin';member.artifactId='RECOVERY-BYTES-'+sha256;const row=copy.packageManifest.artifacts.find(a=>a.sha256===sha256);Object.assign(row,{artifactId:member.artifactId,filename:member.filename});copy.recovery.files[sha256]={...info,byteSize:bytes.length};copy.recovery.retainedFileBytes+=bytes.length-info.byteSize;part.sha256=sha256;part.byteSize=bytes.length;}],
 ];
 for(const [label,edit] of cases.slice(0,2)){
  const result=await compare(label,await edited(edit));
  emit('HISTORY-PROOF-IMPORT-FAULT-'+label,{refused:!result.same.ok,code:result.same.code??null,importHits:result.sameCounts.importHits});
 }
 // The worker's clock reads earlier than every pair's derivation: no derived
 // time is carried, so every root decodes cold (each root is its own pair).
 {
  reset();ledgerOf().shiftPairDerivedAt(3600000);
  const result=await compare('pair-derived-in-the-future',backup,{restore:false});
  // Every root runs its pair check: decoded cold or restored under its root proof (Tier 1.5).
  assert.ok(result.sameCounts.coldRoots+result.sameCounts.restoredRoots>=rootCount,'HISTORY_PROOF_TIER2_DERIVED_ORACLE: a pair derived in the future carried its derived check');
  emit('HISTORY-PROOF-IMPORT-PAIR-DERIVED-IN-THE-FUTURE',{coldRoots:result.sameCounts.coldRoots,restoredRoots:result.sameCounts.restoredRoots,roots:rootCount,importHits:result.sameCounts.importHits});
 }
 // Pairs minted under earlier validators: the root proofs are re-minted under
 // the changed (benign) validators by an export, the pairs are not, so every
 // root decodes cold.
 {
  reset();const undo=swaps.engineProperty(b.worker().realm.runtime);let result;
  try{assert.equal((await exportOutcome(b.store,jobId)).ok,true);result=await compare('pair-validators-earlier',backup,{restore:false,realm:runtime=>runtime===b.worker().realm.runtime?()=>{}:swaps.engineProperty(runtime)});}finally{undo();}
  assert.ok(result.sameCounts.coldRoots+result.sameCounts.restoredRoots>=rootCount,'HISTORY_PROOF_TIER2_PAIR_VALIDATORS_ORACLE: a pair minted under earlier validators served Tier 2');
  emit('HISTORY-PROOF-IMPORT-PAIR-VALIDATORS-EARLIER',{coldRoots:result.sameCounts.coldRoots,restoredRoots:result.sameCounts.restoredRoots,roots:rootCount,importHits:result.sameCounts.importHits});
 }
 for(const [label,edit] of cases.slice(2)){
  const result=await compare(label,await edited(edit));
  emit('HISTORY-PROOF-IMPORT-FAULT-'+label,{refused:!result.same.ok,code:result.same.code??null,importHits:result.sameCounts.importHits});
 }
 // Realm changes applied to both workers before the import.
 for(const [label,realm] of [['schema-definition',swaps.schemaRefusesEarly],['json-parse',swaps.jsonParse],['decompression-stream',swaps.decompression],['engine-property',swaps.engineProperty]]){
  const result=await compare('swap-'+label,backup,{realm});
  emit('HISTORY-PROOF-IMPORT-FAULT-swap-'+label,{refused:!result.same.ok,code:result.same.code??null,importHits:result.sameCounts.importHits});
 }
 // Worker loss: proofs die with the worker; the next export is cold and correct.
 const starts=b.workers.length;b.loseWorker();b.resetCounts();
 const lost=await exportOutcome(b.store,jobId),lostCounts=b.counts(),reference2=await exportOutcome(coldCopy(b.rows,production).store,jobId);
 assert.equal(b.workers.length,starts+1,'HISTORY_PROOF_WORKER_LOSS_ORACLE: a new storage worker realm');
 assert.deepEqual(lost,reference2,'HISTORY_PROOF_WORKER_LOSS_ORACLE: the export after worker loss is correct');
 // A new worker realm holds a new, empty ledger: its export verifies cold
 // (proofs it mints from its own cold reads may serve later entries).
 assert.ok(lostCounts.coldRoots>0,'HISTORY_PROOF_WORKER_LOSS_ORACLE: the export after worker loss is cold');
 // Reload: a new page and worker over the same database.
 const reloaded=browser(source,b.rows);reloaded.resetCounts();const afterReload=await exportOutcome(reloaded.store,jobId);
 assert.deepEqual(afterReload,reference2,'HISTORY_PROOF_RELOAD_ORACLE');assert.ok(reloaded.counts().coldRoots>0,'HISTORY_PROOF_RELOAD_ORACLE: the first export after a reload is cold');
 emit('HISTORY-PROOF-WORKER-LOSS-AND-RELOAD',{lostColdRoots:lostCounts.coldRoots,reloadColdRoots:reloaded.counts().coldRoots,correct:true});
}

// 3. A validator change made after the first proof hit, during the export or
// import: the operation's end recheck redoes it cold, so its outcome is the
// cold outcome under the same change. In the import the change follows its
// first Tier 2 hit (an import hit): the prior's re-binding also re-binds
// entries as export does, and a change there precedes the History loop.
async function midOperationSection(context){
 const {source,emit}=context;
 const b=browser(source),{jobId}=await fixture(b);
 assert.equal((await exportOutcome(b.store,jobId)).ok,true,'HISTORY_PROOF_MID_OPERATION_FIXTURE_ORACLE');
 const backup=await b.store.exportPackage(jobId),ids=(await backupBody(backup)).recovery.entries.map(entry=>entry.id);
 const once=(runtime,kind)=>{let undo=null;runtime.__onProofHit=hit=>{if(hit===kind&&!undo)undo=swaps.schemaRefusesEarly(runtime);};return ()=>{delete runtime.__onProofHit;undo?.();};};
 {
  const worker=b.worker().realm.runtime,undo=once(worker,'export');let proof;b.resetCounts();
  try{proof=await exportOutcome(b.store,jobId);}finally{undo();}
  const hits=b.counts().exportHits,cold=coldCopy(b.rows,source),undoCold=swaps.schemaRefusesEarly(cold.runtime);let reference;try{reference=await exportOutcome(cold.store,jobId);}finally{undoCold();}
  assert.ok(hits>0,'HISTORY_PROOF_MID_OPERATION_ORACLE export: the change follows a proof hit');
  assert.equal(reference.ok,false,'HISTORY_PROOF_MID_OPERATION_ORACLE export: the cold export under the change refuses');
  assert.deepEqual(proof,reference,'HISTORY_PROOF_MID_OPERATION_ORACLE export: a change after a proof hit yields the cold outcome');
  emit('HISTORY-PROOF-MID-EXPORT-VALIDATOR-CHANGE',{exportHits:hits,code:proof.code});
 }
 {
  const before=copyRows(b.rows,b.page),worker=b.worker().realm.runtime,undo=once(worker,'import');let proof;b.resetCounts();
  try{proof=await importOutcome(b,backup,jobId,ids);}finally{undo();}
  const hits=b.counts().importHits,fresh=browser(source,before,{onWorker:runtime=>{swaps.schemaRefusesEarly(runtime.runtime);}}),reference=await importOutcome(fresh,backup,jobId,ids);
  assert.ok(hits>0,'HISTORY_PROOF_MID_OPERATION_ORACLE import: the change follows a Tier 2 hit');
  assert.equal(reference.ok,false,'HISTORY_PROOF_MID_OPERATION_ORACLE import: the cold import under the change refuses');
  assert.deepEqual(proof,reference,'HISTORY_PROOF_MID_OPERATION_ORACLE import: a change after a Tier 2 hit yields the cold outcome');
  emit('HISTORY-PROOF-MID-IMPORT-VALIDATOR-CHANGE',{importHits:hits,code:proof.code});
 }
}

// 4. verify-recoverable-history 191-199 in ONE proof-holding worker: a valid
// active version must not hide an incompatible earlier checkpoint.
async function nestedSection(context){
 const {source,emit}=context;
 const anchor='try{assertProjectIntegrity(row.project,{verifyDerived:false});}catch(error){if(!legacyJobPointerProjection(row.project,{verifyDerived:false})){await quarantine';
 const permissiveReader=replaceOnce(source,anchor,'try{assertProjectIntegrity(row.project,{verifyDerived:false,verifyProjection:false});}catch(error){if(!legacyJobPointerProjection(row.project,{verifyDerived:false})){await quarantine','legacy-reader');
 const b=browser(permissiveReader),{jobId,project}=await fixture(b);
 assert.equal((await exportOutcome(b.store,jobId)).ok,true,'HISTORY_PROOF_NESTED_FIXTURE_ORACLE');
 const saved=b.page.copy(b.rows.get('projects').get(jobId)),bad=b.page.copy(saved);bad.project.job.CURRENT_STAGE='STAGE 30';bad.projectSha256=b.store.projectSha256(bad.project);b.rows.get('projects').set(jobId,bad);
 const incompatible=await b.store.saveCheckpoint(jobId,{expectedProjectRevision:project.revision,label:'Older incompatible projection'});
 b.rows.get('projects').set(jobId,saved);
 await b.store.saveCheckpoint(jobId,{expectedProjectRevision:project.revision,label:'Compatible active version'});
 const refused=await exportOutcome(b.store,jobId),cold=await exportOutcome(coldCopy(b.rows,permissiveReader).store,jobId);
 assert.equal(refused.ok,false,'HISTORY_PROOF_NESTED_ORACLE: the proof-holding export refuses the incompatible retained checkpoint');
 assert.equal(refused.code,'PROJECT_INTEGRITY_FAILED','HISTORY_PROOF_NESTED_ORACLE');assert.ok(refused.issues.some(issue=>/Application projection receipt is invalid|CURRENT_STAGE/.test(issue)),'HISTORY_PROOF_NESTED_ORACLE: issues carried from the worker');
 assert.deepEqual(refused,cold,'HISTORY_PROOF_NESTED_ORACLE: identical to the cold export');
 const entry=historyOf(b.rows,jobId).entries.find(row=>row.id===incompatible);
 assert.ok(entry&&!b.ledger().some(proof=>proof.snapshotSha256===entry.sha256),'HISTORY_PROOF_REFUSED_NEVER_MINTS_ORACLE: the incompatible root has no proof');
 emit('HISTORY-PROOF-NESTED-INCOMPATIBLE',{code:refused.code,issueCount:refused.issues.length,minted:false});
}

// 5. A permissive writer (in-memory mutant) certifies a root that the cold
// check refuses: its certificate is byte-verified, but it never mints.
async function permissiveWriterSection(context){
 const {source,production,emit}=context;
 const validation='try{assertProjectIntegrity(next,{prior,verifyDerived:!commitDerives,requireCurrentProjection:true});}catch(error){if(commitDerives&&error?.code===\'PROJECT_INTEGRITY_FAILED\')assertProjectIntegrity(next,{prior});throw error;}';
 const derived="    const issues=derivedProjectIntegrityIssues(next);\n    if(issues.length)throw";
 const permissive=replaceOnce(replaceOnce(source,validation,'if(globalThis.__permissiveWriter){next.job.CURRENT_STAGE=\'STAGE 30\';}else{'+validation+'}','permissive-writer'),derived,"    const issues=derivedProjectIntegrityIssues(next);\n    if(issues.length&&!globalThis.__permissiveWriter)throw",'permissive-writer-derivation');
 const b=browser(permissive),{jobId}=await fixture(b);let p=await b.store.readProject(jobId);
 b.worker().realm.runtime.__permissiveWriter=true;
 const next=b.store.clone(p);next.job.JOB_TITLE=retainedText('permissive');p=await b.store.writeProject(next,{expectedProjectRevision:p.revision});
 b.worker().realm.runtime.__permissiveWriter=false;
 const root=historyOf(b.rows,jobId).entries.find(entry=>entry.id===historyOf(b.rows,jobId).activeId);
 let checkpoint=null;try{await b.store.saveCheckpoint(jobId,{expectedProjectRevision:p.revision,view:b.page.copy({activeStage:1,activeView:'Records',drafts:{},scrollX:0,scrollY:7})});checkpoint='SAVED';}catch(error){checkpoint=error.code;}
 const refused=await exportOutcome(b.store,jobId),cold=await exportOutcome(coldCopy(b.rows,production).store,jobId);
 assert.equal(b.ledger().some(proof=>proof.snapshotSha256===root.sha256),false,'HISTORY_PROOF_PERMISSIVE_WRITER_ORACLE: a certificate the cold check refuses never mints');
 assert.equal(refused.ok,false,'HISTORY_PROOF_PERMISSIVE_WRITER_ORACLE: the export refuses the permissively written root');
 assert.deepEqual(refused,cold,'HISTORY_PROOF_PERMISSIVE_WRITER_ORACLE: identical to the cold export');
 emit('HISTORY-PROOF-PERMISSIVE-WRITER',{checkpoint,code:refused.code,minted:false});
}

// 6. Credential material only a retained version carries still requires a
// backup password when that version is proven: its classification is the
// proof's, computed from the same bytes.
async function credentialSection(context){
 const {source,production,emit}=context;
 const b=browser(source),{jobId}=await fixture(b);let p=await b.store.readProject(jobId);
 await b.store.putArtifact({artifactId:'HISTORY-PROOF-SECRET',jobId,blob:new Blob(['Exact retained secret bytes.']),filename:'retained-secret.bin',lineage:b.page.copy({stage:1,DISCLOSURE_CLASSIFICATION:'CREDENTIAL_SECRET'})});
 await b.store.saveCheckpoint(jobId,{expectedProjectRevision:p.revision,label:'Saved view'});
 await b.store.deleteArtifact('HISTORY-PROOF-SECRET',jobId);
 const passphrase='history proof reuse passphrase',protectedExport=await b.store.exportPackage(jobId,{passphrase});
 assert.equal(protectedExport.type,'application/vnd.closed-loop.encrypted+json','HISTORY_PROOF_CREDENTIAL_FIXTURE_ORACLE: the retained secret requires protection');
 b.resetCounts();const refused=await exportOutcome(b.store,jobId),hits=b.counts().exportHits,cold=await exportOutcome(coldCopy(b.rows,production).store,jobId);
 assert.ok(hits>0,'HISTORY_PROOF_CREDENTIAL_ORACLE: the proven versions are hits');
 assert.equal(refused.code,'BACKUP_PASSPHRASE_REQUIRED','HISTORY_PROOF_CREDENTIAL_ORACLE: a proven retained secret still requires a backup password');
 assert.deepEqual(refused,cold,'HISTORY_PROOF_CREDENTIAL_ORACLE: identical to the cold export');
 emit('HISTORY-PROOF-RETAINED-CREDENTIAL',{code:refused.code,exportHits:hits});
 for(const label of MINT_CREDENTIAL_CASES)await mintCredentialCase(context,label);
}
// The facts a mint records, the password-deciding credential first, are those
// of the stored bytes under replaceable code that runs in or before the mint.
// clone's prompt-context hook (closedLoopPromptEngine.copyRetainedPromptContextFiles,
// part of the captured validator graph, so a replacement installed before the
// capture is unchanged to every input check; it receives the decoded lineage it
// copies) is replaced in the worker by one that, while a plan is armed:
//  mint-clone-hook: at a call inside a mint, makes Object.entries hide the
//   credential marker until the next microtask (the review reproducer: the
//   mint's credential scan ran after that call);
//  mint-clone-hook-in-place: at a call inside a mint, deletes the marker from
//   the decoded lineage it receives;
//  cold-check-clone-hook-in-place: the same at the read's own inventory check
//   (historyArtifactsSha256 in bindCheckpointBody), before its mint;
//  cold-check-clone-hook-standing: at that inventory check, makes
//   Object.getOwnPropertyDescriptor serve another scrollY for a saved view until
//   the next microtask, so that the change stands into the mint of the same run;
// and decoded-snapshot makes Object.entries hide the marker at the decode
// (instrumented) of each snapshot holding it until the next microtask, undone
// across the read's next await. Armed over the flow that mints the versions of a retained secret and a
// protected export; then, unarmed, every root proof of the job carries the
// facts of its stored bytes (cold-check-clone-hook-in-place: the credential,
// since every realm's inventory check reads the changed rows alike and only the
// cold export classifies a private decode), and a password-less export refuses
// exactly as a cold page-realm store does. changes counts what the plan did;
// a mint calls no prompt-context hook, so the in-mint plans never act.
export const MINT_CREDENTIAL_CASES=Object.freeze(['mint-clone-hook','mint-clone-hook-in-place','cold-check-clone-hook-in-place','cold-check-clone-hook-standing','decoded-snapshot']);
const CREDENTIAL_KEYS=['DISCLOSURE_CLASSIFICATION','disclosureClassification'];
const credentialMarked=item=>Boolean(item)&&typeof item==='object'&&CREDENTIAL_KEYS.some(key=>item[key]==='CREDENTIAL_SECRET');
const holdsCredential=value=>Boolean(value)&&typeof value==='object'&&Object.entries(value).some(([key,item])=>(CREDENTIAL_KEYS.includes(key)&&item==='CREDENTIAL_SECRET')||holdsCredential(item));
function installCredentialHook(t){
 const original=t.closedLoopPromptEngine;
 t.closedLoopPromptEngine=Object.freeze({...original,copyRetainedPromptContextFiles(value,copy){t.__credentialPlan?.atClone(value,walkFrames());return original.copyRetainedPromptContextFiles(value,copy);}});
}
function credentialPlan(t,label){
 const plan={changes:0,active:false,undo(){}};
 const inMint=stack=>stack.some(frame=>frame.startsWith('mintHistorySnapshotProof'));
 const atInventoryCheck=stack=>!inMint(stack)&&stack.some(frame=>frame.startsWith('historyArtifactsSha256'))&&stack.some(frame=>frame.startsWith('bindCheckpointBody'));
 // A change of a realm native, undone at the next microtask.
 const change=(target,key,make)=>{
  if(plan.active)return;plan.active=true;plan.changes++;
  const d=Object.getOwnPropertyDescriptor(target,key),original=d.value;
  plan.undo=()=>{if(plan.active){plan.active=false;Object.defineProperty(target,key,d);}};
  Object.defineProperty(target,key,{...d,value:make(original)});t.queueMicrotask(()=>plan.undo());
 };
 const hideMarker=()=>change(t.Object,'entries',entries=>function(item){const result=Reflect.apply(entries,this,[item]);return plan.active&&credentialMarked(item)?result.filter(([key])=>!CREDENTIAL_KEYS.includes(key)):result;});
 const deleteMarker=value=>{if(!credentialMarked(value))return;plan.changes++;for(const key of CREDENTIAL_KEYS)delete value[key];};
 const otherScroll=gopd=>function(target,key){const result=Reflect.apply(gopd,this,[target,key]);return plan.active&&key==='scrollY'&&result&&target&&typeof target==='object'&&Object.prototype.hasOwnProperty.call(target,'activeView')&&typeof result.value==='number'?{...result,value:result.value+1000}:result;};
 plan.atClone=(value,stack)=>{
  if(label==='mint-clone-hook'&&inMint(stack))hideMarker();
  else if(label==='mint-clone-hook-in-place'&&inMint(stack))deleteMarker(value);
  else if(label==='cold-check-clone-hook-in-place'&&atInventoryCheck(stack))deleteMarker(value);
  else if(label==='cold-check-clone-hook-standing'&&atInventoryCheck(stack))change(t.Object,'getOwnPropertyDescriptor',otherScroll);
 };
 plan.atDecode=payload=>{if(label==='decoded-snapshot'&&holdsCredential(payload))hideMarker();};
 return plan;
}
// Every root proof of the job, against the facts of its stored bytes decoded
// and digested here (in the worker realm, its natives restored).
async function mintedFactMismatches(b,jobId,credentialOnly){
 const realm=b.worker().realm,t=realm.runtime,ledger=ownLedger(t),{metaGet,snapshotKey}=ledger.internals(),digest=value=>t.closedLoopHash.sha256Value(realm.copy(value));
 const proofs=[...ledger.save().roots.values()].flatMap(bucket=>[...bucket.values()]).filter(proof=>proof.jobId===String(jobId)),credential=[],facts=[];
 for(const proof of proofs){
  const saved=await metaGet(snapshotKey(jobId,proof.id)),{packageSha256,...body}=JSON.parse(gunzipSync(Buffer.from(await saved.blob.arrayBuffer())).toString('utf8'));
  if(proof.credential!==holdsCredential(body))credential.push(proof.kind+' '+proof.id+' credential '+proof.credential);
  if(credentialOnly)continue;
  const expected={activeStage:Number(body.view?.activeStage),viewSha256:digest(body.view),descriptorsSha256:digest(body.artifacts),projectPartsSha256:digest(body.projectParts||null),projectReferenceSha256:digest(body.projectReference||null),artifactsSha256:body.artifactManifestSha256};
  for(const [field,value] of Object.entries(expected))if(proof[field]!==value)facts.push(proof.kind+' '+proof.id+' '+field);
 }
 return {proofs:proofs.length,credential,facts};
}
async function mintCredentialCase(context,label){
 const {source,production,emit}=context;
 const b=browser(source,null,{onWorker:realm=>installCredentialHook(realm.runtime)}),{store,page}=b;
 let p=await store.createProject({commandId:'HISTORY-PROOF-REUSE-MINT-'+label});const jobId=p.job.JOB_ID,t=b.worker().realm.runtime;
 const plan=credentialPlan(t,label);t.__credentialPlan=plan;t.__onSnapshotDecoded=payload=>plan.atDecode(payload);
 let protectedType;
 try{
  await store.putArtifact({artifactId:'HISTORY-PROOF-MINT-SECRET',jobId,blob:new Blob(['Exact retained secret bytes.']),filename:'retained-secret.bin',lineage:page.copy({stage:1,DISCLOSURE_CLASSIFICATION:'CREDENTIAL_SECRET'})});
  p=await store.readProject(jobId);
  await store.saveCheckpoint(jobId,{expectedProjectRevision:p.revision,label:'Saved view'});
  await store.deleteArtifact('HISTORY-PROOF-MINT-SECRET',jobId);
  protectedType=(await store.exportPackage(jobId,{passphrase:'history proof mint passphrase'})).type;
 }finally{plan.undo();delete t.__credentialPlan;delete t.__onSnapshotDecoded;}
 assert.equal(protectedType,'application/vnd.closed-loop.encrypted+json','HISTORY_PROOF_CREDENTIAL_FIXTURE_ORACLE '+label+': the retained secret requires protection');
 const minted=await mintedFactMismatches(b,jobId,label==='cold-check-clone-hook-in-place');
 assert.deepEqual(minted.credential,[],'HISTORY_PROOF_CREDENTIAL_ORACLE '+label+': a proof carries another credential classification than its stored bytes');
 assert.deepEqual(minted.facts,[],'HISTORY_PROOF_MINT_FACTS_ORACLE '+label+': a proof carries other facts than its stored bytes');
 assert.ok(minted.proofs>0,'HISTORY_PROOF_CREDENTIAL_FIXTURE_ORACLE '+label+': the job holds proofs');
 const held=copyRows(b.rows,page),refused=await exportOutcome(store,jobId),cold=await exportOutcome(coldCopy(held,production).store,jobId);
 assert.equal(refused.code,'BACKUP_PASSPHRASE_REQUIRED','HISTORY_PROOF_CREDENTIAL_ORACLE '+label+': a proven retained secret still requires a backup password');
 assert.deepEqual(refused,cold,'HISTORY_PROOF_CREDENTIAL_ORACLE '+label+': identical to the cold export');
 if(!label.startsWith('mint-'))assert.ok(plan.changes>0,'HISTORY_PROOF_CREDENTIAL_FIXTURE_ORACLE '+label+': the plan acted');
 emit('HISTORY-PROOF-RETAINED-CREDENTIAL-'+label,{code:refused.code,proofs:minted.proofs,factsEqual:true,changes:plan.changes});
}

// 7. The measured, finite History watchdog: EXPORT_PACKAGE and IMPORT_PACKAGE
// use it; every other command keeps the 600000 ms storage watchdog. The worker
// runs commands one at a time, so each bound starts only when its command
// becomes the current one; a command queued behind a long export is not timed
// while it waits. A fired watchdog rejects with the worker-loss code and names
// its command; without a receipt the export claims unchanged projects.
async function watchdogSection(context){
 const {production,emit}=context;
 const page=()=>{
  const delays=[],timers=[],workers=[];
  class QueueWorker{constructor(){this.posted=[];workers.push(this);}postMessage(message){this.posted.push(message);}terminate(){this.terminated=true;}}
  const r=projectStoreRuntime({sourceOverrides:{'project-store.js':replaceOnce(production,PAGE_SCRIPT,'const STORE_SCRIPT_URL=globalThis.__storeScriptUrl;','watchdog-page')},environment:{Worker:QueueWorker,__storeScriptUrl:`https://closed-loop.invalid/project-store.js?v=${BUILD}`,
   setTimeout:(callback,delay)=>{if(delay>=600000){delays.push(delay);const handle={watchdog:timers.length,callback,cleared:false};timers.push(handle);return handle;}return setTimeout(callback,delay);},
   clearTimeout:handle=>{if(handle&&typeof handle==='object'&&Object.hasOwn(handle,'watchdog')){handle.cleared=true;return;}clearTimeout(handle);}}});
  const reply=(index,error={code:'HISTORY_PROOF_SYNTHETIC_REFUSAL',message:'Synthetic refusal.'})=>{const worker=workers[0],message=worker.posted[index];worker.onmessage({data:{operationId:message.operationId,buildIdentity:message.buildIdentity,ok:false,error}});};
  return {r,delays,timers,workers,reply};
 };
 const tick=()=>new Promise(resolve=>setTimeout(resolve,10));
 {
  const {r,delays,timers,workers,reply}=page();
  assert.equal(r.store.STORAGE_WORKER_HISTORY_TIMEOUT_MS,HISTORY_WATCHDOG_MS,'HISTORY_PROOF_WATCHDOG_PIN_ORACLE: the exported bound equals its stated arithmetic');
  assert.ok(Number.isFinite(HISTORY_WATCHDOG_MS)&&HISTORY_WATCHDOG_MS>r.store.STORAGE_WORKER_TIMEOUT_MS,'HISTORY_PROOF_WATCHDOG_PIN_ORACLE: finite and above the command watchdog');
  // setTimeout fires at once for a delay above 2^31-1 ms.
  assert.ok(HISTORY_WATCHDOG_MS<=2147483647,'HISTORY_PROOF_WATCHDOG_PIN_ORACLE: within the timer range');
  assert.deepEqual([HISTORY_WATCHDOG_PIN.maxCompressedProjectMiB*1048576,HISTORY_WATCHDOG_PIN.maxCheckpoints,HISTORY_WATCHDOG_PIN.maxRestoredProjectMiB*1048576,HISTORY_WATCHDOG_PIN.maxRetainedFileMiB*1048576],[r.store.HISTORY_LIMITS.maxCompressedProjectBytes,r.store.HISTORY_LIMITS.maxCheckpoints,r.store.HISTORY_LIMITS.maxRestoredProjectBytes,r.store.HISTORY_LIMITS.maxRetainedFileBytes],'HISTORY_PROOF_WATCHDOG_PIN_ORACLE: the bound is taken at the declared limits');
  assert.ok(Object.values(HISTORY_WATCHDOG_MEASURED_SHAPES.restoredMiB).every(rate=>rate<=HISTORY_WATCHDOG_PIN.coldMsPerRestoredMiB)&&Object.values(HISTORY_WATCHDOG_MEASURED_SHAPES.perVersion).every(rate=>rate<=HISTORY_WATCHDOG_PIN.coldMsPerVersion),'HISTORY_PROOF_WATCHDOG_SHAPES_ORACLE: the pinned rates cover every measured shape');
  const exported=r.store.exportPackage('JOB-WATCHDOG',{});await tick();
  const written=r.store.writeProject({job:{JOB_ID:'JOB-WATCHDOG'}});await tick();
  const imported=r.store.importPackage(new Blob(['{}']));await tick();
  assert.deepEqual(workers[0].posted.map(message=>message.method),['EXPORT_PACKAGE','WRITE_PROJECT','IMPORT_PACKAGE'],'HISTORY_PROOF_WATCHDOG_ORACLE: one worker, posting order');
  assert.deepEqual(delays,[HISTORY_WATCHDOG_MS],'HISTORY_PROOF_WATCHDOG_QUEUE_ORACLE: only the current command is timed; queued commands wait untimed');
  reply(0);await assert.rejects(exported,error=>error.code==='HISTORY_PROOF_SYNTHETIC_REFUSAL'&&error.existingProjectsUnchanged===true,'HISTORY_PROOF_WATCHDOG_ORACLE: the export refusal keeps its code');await tick();
  assert.deepEqual(delays,[HISTORY_WATCHDOG_MS,r.store.STORAGE_WORKER_TIMEOUT_MS],'HISTORY_PROOF_WATCHDOG_QUEUE_ORACLE: the next command is timed once it is current, with its own bound');
  assert.equal(timers[0].cleared,true,'HISTORY_PROOF_WATCHDOG_ORACLE: a settled command clears its watchdog');
  reply(1);await assert.rejects(written,error=>error.code==='HISTORY_PROOF_SYNTHETIC_REFUSAL');await tick();
  assert.deepEqual(delays,[HISTORY_WATCHDOG_MS,r.store.STORAGE_WORKER_TIMEOUT_MS,HISTORY_WATCHDOG_MS],'HISTORY_PROOF_WATCHDOG_QUEUE_ORACLE: per-command bounds in order');
  timers[2].callback();
  await assert.rejects(imported,error=>error.code==='STORAGE_WORKER_STOPPED'&&error.message===`Storage worker did not return IMPORT_PACKAGE within ${HISTORY_WATCHDOG_MS} ms. Its durable commit receipt is being checked before retry is permitted.`&&error.existingProjectsUnchanged===true,'HISTORY_PROOF_WATCHDOG_ORACLE: a fired watchdog names its command');
  assert.equal(workers[0].terminated,true,'HISTORY_PROOF_WATCHDOG_ORACLE: the timed-out worker is terminated');
 }
 {
  const {r,timers}=page();const exported=r.store.exportPackage('JOB-WATCHDOG',{});await tick();timers[0].callback();
  await assert.rejects(exported,error=>error.code==='STORAGE_WORKER_STOPPED'&&error.message===`Storage worker did not return EXPORT_PACKAGE within ${HISTORY_WATCHDOG_MS} ms. Its durable commit receipt is being checked before retry is permitted.`&&error.existingProjectsUnchanged===true,'HISTORY_PROOF_WATCHDOG_ORACLE: a fired export watchdog without a committed receipt claims unchanged projects');
 }
 emit('HISTORY-PROOF-WATCHDOG',{historyTimeoutMs:HISTORY_WATCHDOG_MS,commandTimeoutMs:STORAGE_WORKER_TIMEOUT_FOR_REPORT(production),queuedCommandsUntimed:true});
}
const STORAGE_WORKER_TIMEOUT_FOR_REPORT=source=>Number(/const STORAGE_WORKER_TIMEOUT_MS=(\d+)/.exec(source)?.[1]);

// 8. Pair proofs carry custody and source checks of exact descriptor rows. A
// legacy project's UTF-16LE original source has mediaType
// 'application/octet-stream', the normalized default; a crafted version B
// equal to A but with that descriptor's mediaType removed has A's normalized
// descriptors and is refused cold (SOURCE_ARCHIVE_INTEGRITY_FAILED).
async function pairDescriptorSection(context){
 const {source,emit}=context;
 const permissiveCustody=replaceOnce(source,"if(row?.mediaType!==source.mediaType||lineage?.schema!==ORIGINAL_SOURCE_SCHEMA","if((!globalThis.__permissiveCustody&&row?.mediaType!==source.mediaType)||lineage?.schema!==ORIGINAL_SOURCE_SCHEMA",'permissive-custody');
 const worker=(name,rows,code=source)=>{const realm=projectStoreRuntime({sourceOverrides:{'project-store.js':code},environment:workerEnvironment(name)});if(rows)for(const [family,data] of rows)realm.rows.set(family,new Map([...data].map(([key,value])=>[key,realm.copy(value)])));return realm;};
 const outcome=async promise=>{try{const value=await promise;return {ok:true,revision:value?.revision??null};}catch(error){return failure(error);}};
 // A legacy localStorage project migrates with its UTF-16LE original source.
 const legacyRuntime=projectStoreRuntime({sourceOverrides:{'project-store.js':source}});
 const legacy=plain(legacyRuntime.core.createBlankState('JOB-HISTORY-PROOF-PAIR'));legacy.schema='closed-loop-project/2';delete legacy.job.CONTRACT_PROFILE_ID;
 legacyRuntime.runtime.localStorage.setItem(legacyRuntime.store.LEGACY_KEYS[0],JSON.stringify(legacy));
 const migrated=(await legacyRuntime.store.readAll()).find(project=>project.job.JOB_ID==='JOB-HISTORY-PROOF-PAIR'),jobId=migrated.job.JOB_ID;
 const sources=(migrated.projectData.migrationArchives||[]).filter(row=>row.kind==='ORIGINAL_PROJECT_SOURCE');
 assert.ok(sources.some(row=>row.mediaType==='application/octet-stream'),'HISTORY_PROOF_PAIR_FIXTURE_ORACLE: a UTF-16LE original source');
 // One write and one checkpoint in a storage worker, then the minting export.
 const w=worker('PAIR-W',legacyRuntime.rows);await w.store.ready;
 {let p=await w.store.readProject(jobId);const next=w.store.clone(p);next.job.JOB_TITLE='Pair descriptor title '+'retained content '.repeat(300);p=await w.store.writeProject(next,{expectedProjectRevision:p.revision});
  await w.store.saveCheckpoint(jobId,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,view:w.copy({activeStage:1,activeView:'Workflow',drafts:{},scrollX:0,scrollY:3}),label:'Saved view'});}
 const backup=await w.store.exportPackage(jobId);assert.equal(backup.type,'application/gzip');
 const pre=copyRows(w.rows,w);
 // B: A's root snapshot with a new identity, A as parent, and the original
 // source descriptor's mediaType removed.
 const body=await backupBody(backup),recovery=body.recovery,active=recovery.entries.find(entry=>entry.id===recovery.activeId),rootA=active.projectReference?recovery.entries.find(entry=>entry.id===active.projectReference.checkpointId):active;
 const craft=async keepMediaType=>{
  const copy=plain(body),{member,snapshot}=await snapshotMember(copy,rootA.id),idB=randomUUID();snapshot.id=idB;snapshot.parentId=rootA.id;snapshot.label='Crafted copy';
  const row=snapshot.artifacts.find(descriptor=>sources.some(source=>source.artifactId===descriptor.artifactId));assert.ok(row,'HISTORY_PROOF_PAIR_FIXTURE_ORACLE: the source is in the checkpoint inventory');if(!keepMediaType)delete row.mediaType;
  const encoded=await w.runtime.__compressPackage(w.copy(snapshot)),bytes=Buffer.from(await encoded.blob.arrayBuffer()),shaB=await w.runtime.closedLoopHash.sha256Bytes(encoded.blob);
  copy.recovery.entries.push({...plain(rootA),id:idB,parentId:rootA.id,label:'Crafted copy',sha256:shaB,byteSize:bytes.length});copy.recovery.compressedProjectBytes+=bytes.length;
  const memberB={...plain(member),artifactId:'RECOVERY-SNAPSHOT-'+idB,filename:idB+'.checkpoint.gz',checkpointId:idB,byteSize:bytes.length,sha256:shaB,base64:bytes.toString('base64')};copy.artifacts.push(memberB);
  copy.packageManifest.artifacts.push({artifactId:memberB.artifactId,filename:memberB.filename,mediaType:memberB.mediaType,byteSize:memberB.byteSize,sha256:memberB.sha256});copy.packageManifest.artifactCount=copy.artifacts.length;
  return {blob:(await w.runtime.__compressPackage(w.copy(copy))).blob,idB,shaB};
 };
 const crafted=await craft(false),kept=await craft(true);
 // Controls: the unmodified backup and the crafted copy with mediaType kept import.
 assert.equal((await outcome(worker('PAIR-CONTROL-1',pre).store.importPackage(backup))).ok,true,'HISTORY_PROOF_PAIR_FIXTURE_ORACLE: the unmodified backup imports');
 assert.equal((await outcome(worker('PAIR-CONTROL-2',pre).store.importPackage(kept.blob))).ok,true,'HISTORY_PROOF_PAIR_FIXTURE_ORACLE: the crafted copy with its mediaType imports');
 const fresh=await outcome(worker('PAIR-FRESH',pre).store.importPackage(crafted.blob));
 assert.equal(fresh.code,'SOURCE_ARCHIVE_INTEGRITY_FAILED','HISTORY_PROOF_PAIR_FIXTURE_ORACLE: a fresh worker refuses B');
 // (a) Refused import, then a same-session retry of the same bytes.
 const first=await outcome(w.store.importPackage(crafted.blob));
 assert.deepEqual(first,fresh,'HISTORY_PROOF_PAIR_DESCRIPTOR_ORACLE: the first import refuses as a fresh worker does');
 assert.equal(w.runtime.__historyProofLedger.roots().some(proof=>proof.snapshotSha256===crafted.shaB),false,'HISTORY_PROOF_REFUSED_WITHDRAWN_ORACLE: a version its own artifact checks refused keeps no proof');
 w.runtime.__historyCounts=counts();const retry=await outcome(w.store.importPackage(crafted.blob));
 assert.deepEqual(retry,fresh,'HISTORY_PROOF_PAIR_DESCRIPTOR_ORACLE: a same-session retry refuses as a fresh worker does');
 assert.equal(historyOf(w.rows,jobId).entries.some(entry=>entry.id===crafted.idB),false,'HISTORY_PROOF_PAIR_DESCRIPTOR_ORACLE: the refused version is not committed');
 // (b) B already retained locally (written by a permissive importer mutant),
 // proven by an export (which runs no artifact checks), then a same-session
 // import of that export: B's proof must not borrow A's pair.
 const permissive=worker('PAIR-PERMISSIVE',pre,permissiveCustody);permissive.runtime.__permissiveCustody=true;
 assert.equal((await outcome(permissive.store.importPackage(crafted.blob))).ok,true,'HISTORY_PROOF_PAIR_FIXTURE_ORACLE: the permissive importer retains B');
 const retained=copyRows(permissive.rows,permissive),holder=worker('PAIR-HOLDER',retained);
 const exported=await holder.store.exportPackage(jobId);assert.ok(holder.runtime.__historyProofLedger.roots().some(proof=>proof.snapshotSha256===crafted.shaB),'HISTORY_PROOF_PAIR_FIXTURE_ORACLE: the export proves B');
 const holderPre=copyRows(holder.rows,holder),sameSession=await outcome(holder.store.importPackage(exported)),freshRetained=await outcome(worker('PAIR-FRESH-RETAINED',holderPre).store.importPackage(exported));
 assert.equal(freshRetained.ok,false,'HISTORY_PROOF_PAIR_FIXTURE_ORACLE: a fresh worker refuses the retained B');
 assert.deepEqual(sameSession,freshRetained,'HISTORY_PROOF_PAIR_DESCRIPTOR_ORACLE: a proven version with other descriptor rows must not use another version\'s pair');
 emit('HISTORY-PROOF-PAIR-DESCRIPTORS',{refused:fresh.code,retry:retry.code,retainedRefused:freshRetained.code,withdrawn:true});
}

// 9. Minting rules. A root accepted only through the legacy job-pointer
// tolerance never mints, nor does a view reference of an unproven root; each
// layer of the export check of a proven reference is tested on its own.
async function mintingSection(context){
 const {source,emit}=context;
 const MARK='Exact retained History title 1 ';
 // Test-only: in this realm a root titled MARK fails the strict static check
 // (an injected schema issue) and passes only through a forced legacy tolerance.
 const tolerant=replaceOnce(source,'function legacyJobPointerProjection(project,{verifyDerived=true,verifyProjection=true}={}){','function legacyJobPointerProjection(project,options){if(globalThis.__legacyTolerated?.(project))return {repairs:[]};return legacyJobPointerProjectionStrict(project,options);}\nfunction legacyJobPointerProjectionStrict(project,{verifyDerived=true,verifyProjection=true}={}){','legacy-tolerance');
 const marked=project=>String(project?.job?.JOB_TITLE||'').startsWith(MARK);
 const install=runtime=>{runtime.__legacyTolerated=marked;const original=runtime.closedLoopWorkflowSchema,shape=original.projectShapeIssues;runtime.closedLoopWorkflowSchema=Object.freeze({...original,projectShapeIssues:(project,collections)=>marked(project)?['Injected strict refusal of a tolerated legacy root.',...shape(project,collections)]:shape(project,collections)});return ()=>{runtime.closedLoopWorkflowSchema=original;delete runtime.__legacyTolerated;};};
 const b=browser(tolerant),{jobId}=await fixture(b);
 // A new worker (empty ledger) in which the change holds from its start.
 b.onWorker=realm=>{install(realm.runtime);};b.loseWorker();
 const proven=await exportOutcome(b.store,jobId),cold=coldCopy(b.rows,tolerant),undo=install(cold.runtime);let reference;try{reference=await exportOutcome(cold.store,jobId);}finally{undo();}
 assert.equal(proven.ok,true,'HISTORY_PROOF_LEGACY_TOLERANCE_FIXTURE_ORACLE: the tolerated root exports');assert.deepEqual(proven,reference,'HISTORY_PROOF_LEGACY_TOLERANCE_ORACLE: identical to the cold export');
 const state=historyOf(b.rows,jobId),ledger=b.ledger(),unproven=state.entries.filter(entry=>!entry.projectReference&&!ledger.some(proof=>proof.snapshotSha256===entry.sha256)),toleratedRoot=unproven[0];
 assert.equal(unproven.length,1,'HISTORY_PROOF_LEGACY_TOLERANCE_ORACLE: exactly the root accepted only through the legacy job-pointer tolerance stays unproven');
 assert.ok(state.entries.some(entry=>entry.projectReference?.checkpointId===toleratedRoot.id),'HISTORY_PROOF_LEGACY_TOLERANCE_FIXTURE_ORACLE: the tolerated root has view references');
 assertReferencesRooted(b.ledger(),'tolerated root');
 assert.equal(b.ledger().some(proof=>proof.kind==='reference'&&proof.rootSnapshotSha256===toleratedRoot.sha256),false,'HISTORY_PROOF_REFERENCE_ROOT_ORACLE: a reference of an unproven root minted');
 // Layers of the export check of a proven view reference, each on its own.
 {
  // Every value handed to the worker's checks is that realm's own copy.
  const realm=b.worker().realm.runtime,own=value=>b.worker().realm.copy(value),I=realm.__historyProofLedger.internals(),ref=own(state.entries.find(entry=>entry.projectReference&&entry.projectReference.checkpointId!==toleratedRoot.id)),root=own(state.entries.find(entry=>entry.id===ref.projectReference.checkpointId));
  const proof=I.historyRootProof(jobId,ref.sha256),rootProof=I.historyRootProof(jobId,root.sha256);assert.ok(proof&&rootProof,'HISTORY_PROOF_LAYER_FIXTURE_ORACLE');
  assert.equal(I.historyProofFactsMatch(proof,jobId,ref),true,'HISTORY_PROOF_LAYER_FIXTURE_ORACLE: the proven reference matches its entry');
  const other=state.entries.find(entry=>!entry.projectReference&&entry.id!==root.id&&entry.projectSha256===ref.projectSha256)||state.entries.find(entry=>!entry.projectReference&&entry.id!==root.id);
  for(const [label,changed] of [['other-root',{...ref,projectReference:{...ref.projectReference,checkpointId:other.id,snapshotSha256:other.sha256}}],['dropped-reference',(({projectReference,...rest})=>rest)(ref)]])
   assert.equal(I.historyProofFactsMatch(proof,jobId,own(changed)),false,'HISTORY_PROOF_FACTS_LAYER_ORACLE '+label+': a changed project reference still matched the proof');
  const saved=await I.metaGet(I.snapshotKey(jobId,ref.id)),base=snapshotSha256=>new Map([[root.id,{snapshotSha256,proven:true,projectSha256:rootProof.verifiedProjectSha256,workSha256:rootProof.verifiedWorkSha256}]]);
  const bound=await I.provenExportEntry(jobId,ref,saved,base(root.sha256),I.checkpointBytePrimitives(saved.blob),I.historyProofOperation(),new Map());
  assert.ok(bound,'HISTORY_PROOF_LAYER_FIXTURE_ORACLE: the reference is proven against its verified root');
  const unbound=await I.provenExportEntry(jobId,ref,saved,base('a'.repeat(64)),I.checkpointBytePrimitives(saved.blob),I.historyProofOperation(),new Map());
  assert.equal(unbound,null,'HISTORY_PROOF_ROOT_BINDING_LAYER_ORACLE: a reference proof was used against a root verified as other bytes');
 }
 emit('HISTORY-PROOF-MINTING-RULES',{toleratedRootMinted:false,referenceOfUnprovenRootMinted:false,layers:['project-reference','root-binding']});
}

// 10. The page realm and runtimes without a storage worker never hold proofs.
async function realmsSection(context){
 const {source,emit}=context;
 const b=browser(source),{jobId,initial}=await smallFixture(b);
 assert.equal((await exportOutcome(b.store,jobId)).ok,true);
 // A page-realm History decode (not a worker command).
 assert.ok(await b.page.store.readHistoryView(jobId),'HISTORY_PROOF_REALM_FIXTURE_ORACLE: a page-realm History read');
 assert.equal(b.page.runtime.__historyProofLedger.roots().length,0,'HISTORY_PROOF_REALM_ORACLE: the page realm holds no proofs');
 const cold=coldCopy(b.rows,source);
 assert.equal((await exportOutcome(cold.store,jobId)).ok,true);cold.runtime.__historyCounts=counts();assert.equal((await exportOutcome(cold.store,jobId)).ok,true);
 assert.equal(cold.runtime.__historyProofLedger.roots().length,0,'HISTORY_PROOF_REALM_ORACLE: a runtime without a storage worker holds no proofs');
 assert.equal(cold.runtime.__historyCounts.exportHits,0,'HISTORY_PROOF_REALM_ORACLE: its second export takes no proof hit');
 assert.ok(cold.runtime.__historyCounts.decodes>0,'HISTORY_PROOF_REALM_ORACLE: its second export decodes cold');
 // A reload (a new worker, empty ledger), then a stale tab's view checkpoint
 // against its earlier source version (no write certificate): its commit reads
 // that source root cold (proving it) and the committed view reference gains
 // its proof against that root.
 b.loseWorker();
 const id=await b.store.saveCheckpoint(jobId,{expectedProjectRevision:initial.revision,expectedStateSha256:initial.projectSha256,view:b.page.copy({activeStage:1,activeView:'Records',drafts:{},scrollX:0,scrollY:77}),label:'Saved view'});
 const state=historyOf(b.rows,jobId),saved=state.entries.find(entry=>entry.id===id),reloaded=b.ledger();
 assert.ok(saved?.projectReference,'HISTORY_PROOF_REALM_FIXTURE_ORACLE: the view checkpoint is a reference');
 assert.ok(reloaded.some(proof=>proof.kind==='root'&&proof.snapshotSha256===saved.projectReference.snapshotSha256),'HISTORY_PROOF_MINT_ORACLE reload: the first checkpoint after a reload proves its root');
 assert.ok(reloaded.some(proof=>proof.kind==='reference'&&proof.snapshotSha256===saved.sha256),'HISTORY_PROOF_MINT_ORACLE reload: a view reference committed without a write certificate gains its proof');
 assertReferencesRooted(reloaded,'reload');
 emit('HISTORY-PROOF-REALMS',{pageProofs:0,adapterProofs:0,adapterSecondExportDecodes:cold.runtime.__historyCounts.decodes,reloadedCheckpointProven:true});
}

// 11. An export's only write is its final verified-export record. When that
// record may have committed (a missing acknowledgement, a worker lost after
// it), the outcome is unconfirmed exactly as in the page realm; a worker lost
// before it leaves projects unchanged.
async function unconfirmedExportSection(context){
 const {source,emit}=context;
 const COMMIT="recordWorkerCommit(tx,operationId,project,project.projectSha256);await finished;return result;";
 let hooked=replaceOnce(source,"exportRecord.protectionProfile=passphrase?ENCRYPTED_EXPORT_PROFILE.schema:'UNENCRYPTED';","exportRecord.protectionProfile=passphrase?ENCRYPTED_EXPORT_PROFILE.schema:'UNENCRYPTED';if(globalThis.__exportBeforeCommit)await globalThis.__exportBeforeCommit();",'export-before-commit');
 hooked=hooked.split(COMMIT).length===2?replaceOnce(hooked,COMMIT,"recordWorkerCommit(tx,operationId,project,project.projectSha256);await finished;if(globalThis.__exportAfterCommit)await globalThis.__exportAfterCommit();return result;",'export-after-commit'):replaceOnce(hooked,"value:exportRecord,updatedAt:now()});await finished;return result;","value:exportRecord,updatedAt:now()});await finished;if(globalThis.__exportAfterCommit)await globalThis.__exportAfterCommit();return result;",'export-after-commit');
 const deadline=()=>{throw Object.assign(new Error('Storage transaction did not return within 30000 ms. Reload and verify the saved project before retrying.'),{code:'STORAGE_TRANSACTION_TIMEOUT',existingProjectsUnchanged:false});};
 const exported=key=>b=>b.rows.get('meta').get('lastVerifiedExport:'+key)?.value?.at??null;
 const receipts=b=>[...b.rows.get('meta').keys()].filter(key=>key.startsWith('storageOperation:'));
 const scenario=async(routing,hooks)=>{
  const b=browser(routing==='page'?replaceOnce(hooked,EXPORT_ROUTE,'','page-routing'):hooked),{jobId}=await smallFixture(b);
  for(const realm of [b.page.runtime,...b.workers.map(worker=>worker.realm.runtime)])Object.assign(realm,hooks.realm||{});
  const prior=exported(jobId)(b);let done=false;const pending=b.store.exportPackage(jobId).then(()=>({ok:true}),error=>({ok:false,code:error.code,message:error.message,existingProjectsUnchanged:error.existingProjectsUnchanged})).finally(()=>{done=true;});
  if(hooks.lose){for(let wait=0;wait<500&&!hooks.lose.ready(b,jobId,prior);wait++)await new Promise(resolve=>setTimeout(resolve,10));assert.equal(done,false);b.loseWorker();}
  const result=await pending;await new Promise(resolve=>setTimeout(resolve,20));
  return {result,written:exported(jobId)(b)!==prior,receipts:receipts(b).length};
 };
 const committed=(b,jobId,prior)=>exported(jobId)(b)!==prior;
 const page=await scenario('page',{realm:{__exportAfterCommit:deadline}}),worker=await scenario('worker',{realm:{__exportAfterCommit:deadline}});
 assert.equal(page.result.existingProjectsUnchanged,false,'HISTORY_PROOF_UNCONFIRMED_EXPORT_FIXTURE_ORACLE: the page-realm export reports a missing acknowledgement as unconfirmed');
 assert.deepEqual(worker.result,page.result,'HISTORY_PROOF_UNCONFIRMED_EXPORT_ORACLE: a missing acknowledgement of the final record is unconfirmed, as in the page realm');
 assert.equal(worker.written,true);assert.equal(worker.receipts,0,'HISTORY_PROOF_UNCONFIRMED_EXPORT_ORACLE: the recovered receipt is cleared');
 const lostAfter=await scenario('worker',{realm:{__exportAfterCommit:()=>new Promise(()=>{})},lose:{ready:committed}});
 assert.equal(lostAfter.written,true);
 assert.deepEqual(lostAfter.result,{ok:false,code:'STORAGE_WORKER_STOPPED',message:'Synthetic storage worker loss.',existingProjectsUnchanged:false},'HISTORY_PROOF_UNCONFIRMED_EXPORT_ORACLE: a worker lost after the final record committed is unconfirmed');
 assert.equal(lostAfter.receipts,0,'HISTORY_PROOF_UNCONFIRMED_EXPORT_ORACLE: the recovered receipt is cleared');
 let reachedCommit=false;
 const lostBefore=await scenario('worker',{realm:{__exportBeforeCommit:()=>{reachedCommit=true;return new Promise(()=>{});}},lose:{ready:()=>reachedCommit}});
 assert.equal(lostBefore.written,false);
 assert.deepEqual(lostBefore.result,{ok:false,code:'STORAGE_WORKER_STOPPED',message:'Synthetic storage worker loss.',existingProjectsUnchanged:true},'HISTORY_PROOF_UNCONFIRMED_EXPORT_ORACLE: a worker lost before the final record leaves projects unchanged');
 emit('HISTORY-PROOF-UNCONFIRMED-EXPORT',{deadlineAfterCommit:worker.result.existingProjectsUnchanged,lostAfterCommit:lostAfter.result.existingProjectsUnchanged,lostBeforeCommit:lostBefore.result.existingProjectsUnchanged});
}

// 12. The lazy first use is awaited only where proofs are minted (the worker,
// whose arguments are its own copies). Elsewhere a caller's change made right
// after the call is never read: the command and the canonical project are
// captured synchronously, as before the first use existed.
async function inputCaptureSection(context){
 const {source,emit}=context;
 const outcome=async promise=>{try{const value=await promise;return {ok:true,revision:value?.revision??null,title:value?.job?.JOB_TITLE??null};}catch(error){return failure(error);}};
 const native=async mutate=>{
  const r=projectStoreRuntime({sourceOverrides:{'project-store.js':source}}),p=await r.store.createProject({commandId:'HISTORY-PROOF-CAPTURE'});
  const command=r.copy({jobId:p.job.JOB_ID,stage:22,results:[{testId:'HISTORY-PROOF-CAPTURE-TEST',runtimeResult:{},inputArtifacts:[]}],expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256});
  const pending=r.store.commitNativeProductResults(command);mutate?.(command);return outcome(pending);
 };
 const unchanged=await native();
 for(const [label,mutate] of [['stage',command=>{command.stage=7;}],['revision',command=>{command.expectedProjectRevision+=5;}]])
  assert.deepEqual(await native(mutate),unchanged,'HISTORY_PROOF_INPUT_CAPTURE_ORACLE native '+label+': a change made after the call was read');
 const r=projectStoreRuntime({sourceOverrides:{'project-store.js':source}}),p=await r.store.createProject({commandId:'HISTORY-PROOF-CAPTURE-WRITE'}),next=r.store.clone(p);
 next.job.JOB_TITLE='Captured History proof title';const pending=r.store.writeProject(next,{expectedProjectRevision:p.revision});next.job.JOB_TITLE='Changed after the call';
 const written=await outcome(pending);
 assert.equal(written.title,'Captured History proof title','HISTORY_PROOF_INPUT_CAPTURE_ORACLE write: a change made after the call was read');
 emit('HISTORY-PROOF-INPUT-CAPTURE',{nativeOutcome:unchanged.code||'OK',writeCaptured:true});
}

// 13. The prior's active checkpoint (provenRetainedCheckpoint): an import
// prepares its prior project, whose no-op preparation proves the local active
// checkpoint restorable. In a proof-holding worker that checkpoint is re-bound
// to its proofs instead of read cold. Each fault in the local store after the
// proofs exist, each realm change before the import or right after that
// re-binding, and a recovery-compatibility refusal of a local version the
// backup does not hold (its pair derived in the future, or no pair) imports
// exactly as a fresh worker's cold import over the same rows. The local
// faults include parts the History manifest no longer retains and a
// manifest refusal off the active chain, which only the re-binding's own
// manifest and retained-parts checks see. A validator change that refuses
// every version by its revision, made after the verdict (left in place, or
// undone when the History loop reaches the active version), refuses at the
// same version as cold: the History loop walks the validators again. The
// checkpoint's History file damaged (or removed) after the preparation's own
// artifact-row check, at the start of the retained-checkpoint read, is seen
// only by the re-binding's re-read of the checkpoint's files, or by the cold
// read: it is refused as cold and never re-bound.
export const RETAINED_LATE_FAULT_CASES=Object.freeze(['local-checkpoint-file-bytes','local-checkpoint-file-removed']);
export const RETAINED_FAULT_CASES=Object.freeze(['local-active-snapshot-bytes','local-root-snapshot-bytes','local-root-part-bytes','local-root-part-removed','local-root-segment-bytes','local-checkpoint-file-bytes','local-checkpoint-file-removed','local-record-label','local-manifest-stage','local-root-part-unretained','local-root-segment-unretained','local-manifest-missing-parent']);
export const RETAINED_REALM_CASES=Object.freeze(['text-encoder','hash-sha256-bytes','json-parse','decompression-stream','blob-array-buffer','engine-property','schema-definition']);
export const RETAINED_AFTER_VERDICT_CASES=Object.freeze(['schema-named','schema-named-transient']);
async function retainedCheckpointSection(context){
 const {source,emit}=context;
 const b=browser(source),{jobId}=await fixture(b);
 assert.equal((await exportOutcome(b.store,jobId)).ok,true,'HISTORY_PROOF_RETAINED_FIXTURE_ORACLE: the minting export');
 const backup=await b.store.exportPackage(jobId),backupRecovery=(await backupBody(backup)).recovery,ids=backupRecovery.entries.map(entry=>entry.id);
 const ledgerOf=()=>b.worker().realm.runtime.__historyProofLedger;
 const hold=()=>({rows:copyRows(b.rows,b.page),ledger:ledgerOf().save()});
 const resetTo=held=>{for(const [name,data] of held.rows)b.rows.set(name,new Map([...data].map(([key,value])=>[key,b.page.copy(value)])));ledgerOf().restore(held.ledger);};
 // fault: an in-place edit of the rows; realm: a change applied to both
 // workers before the import; at: a change made at the same point of the
 // prior's preparation in both workers (proven in one, cold in the other),
 // given that worker's realm and its database rows, and undone at at.until
 // (a later point of the import), when given.
 const compare=async(label,held,{fault=null,realm=null,at=null,ledger=null,blob=backup}={})=>{
  resetTo(held);fault?.(b.rows);ledger?.(ledgerOf());
  // Natives may be shared by every realm of this process: each runtime's
  // change is applied, used and undone in turn.
  const before=copyRows(b.rows,b.page),undos=[],apply=(runtime,rows)=>{
   if(realm)undos.push(realm(runtime));
   if(at){let applied=false,undo=null;runtime.__onImportReuse=(point,id)=>{if(point===at.point&&!applied){applied=true;undo=at.change(runtime,rows);}else if(undo&&at.until&&point===at.until.point&&id===at.until.id){undo();undo=null;}};undos.push(()=>{undo?.();undo=null;delete runtime.__onImportReuse;});}
  };
  const undoAll=()=>{for(const undo of undos.splice(0).reverse())undo?.();};
  b.resetCounts();let same;
  try{apply(b.worker().realm.runtime,b.rows);same=await importOutcome(b,blob,jobId,ids);}finally{undoAll();}
  const sameCounts={...b.counts()};let other;
  try{const fresh=browser(source,before,{onWorker:realm||at?worker=>apply(worker.runtime,before):null});other=await importOutcome(fresh,blob,jobId,ids);}finally{undoAll();}
  assert.deepEqual(same,other,'HISTORY_PROOF_RETAINED_EQUIVALENCE_ORACLE '+label+': a proof-holding worker must import exactly as a fresh cold worker');
  return {same,sameCounts};
 };
 const holding=hold();
 const happy=await compare('same-session',holding);
 assert.equal(happy.same.ok,true,'HISTORY_PROOF_RETAINED_FIXTURE_ORACLE: the same-session import succeeds');
 assert.ok(happy.same.stored.activatedDigestConsistent,'HISTORY_PROOF_RETAINED_EQUIVALENCE_ORACLE: the activated project matches its stored digest');
 assert.equal(happy.sameCounts.retainedHits,1,'HISTORY_PROOF_RETAINED_HIT_ORACLE: the prior\'s active checkpoint is re-bound to its proofs, not read cold');
 emit('HISTORY-PROOF-RETAINED-HAPPY',{retainedHits:happy.sameCounts.retainedHits,importHits:happy.sameCounts.importHits,identical:true});
 // A local version the backup does not hold: a later write and its view
 // checkpoint. A recovery-compatibility refusal of it is raised only by its
 // cold read; with its pair derived in the future, or without a pair, the
 // import must read it cold and refuse.
 let p=await b.store.readProject(jobId);{const next=b.store.clone(p);next.job.JOB_TITLE=retainedText('local only');next.vendorExtension=b.page.copy(retainedRecords(9));p=await b.store.writeProject(next,{expectedProjectRevision:p.revision});}
 await b.store.saveCheckpoint(jobId,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,view:b.page.copy({activeStage:1,activeView:'Workflow',drafts:{},scrollX:0,scrollY:91}),label:'Saved view'});
 const localOnly=hold(),LOCAL_MARK='Exact retained History title local only ';
 const refuseLocal=runtime=>{runtime.__recoveryRefusal=project=>String(project?.job?.JOB_TITLE||'').startsWith(LOCAL_MARK);return ()=>{delete runtime.__recoveryRefusal;};};
 const local=await compare('local-only',localOnly);
 assert.equal(local.same.ok,true,'HISTORY_PROOF_RETAINED_FIXTURE_ORACLE: the older backup imports over the later local version');
 assert.equal(local.sameCounts.retainedHits,1,'HISTORY_PROOF_RETAINED_HIT_ORACLE: the later local checkpoint is re-bound to its proofs');
 emit('HISTORY-PROOF-RETAINED-LOCAL-ONLY',{retainedHits:local.sameCounts.retainedHits,identical:true});
 const carried=await compare('local-only-derived-in-the-future',localOnly,{realm:refuseLocal,ledger:ledger=>ledger.shiftPairDerivedAt(3600000)});
 assert.equal(carried.same.code,'HISTORY_VERSION_INCOMPATIBLE','HISTORY_PROOF_RETAINED_DERIVED_ORACLE: a pair derived in the future carried its derived check');
 assert.equal(carried.sameCounts.retainedHits,0,'HISTORY_PROOF_RETAINED_DERIVED_ORACLE: a pair derived in the future was used');
 emit('HISTORY-PROOF-RETAINED-DERIVED-IN-THE-FUTURE',{refused:!carried.same.ok,code:carried.same.code??null,retainedHits:carried.sameCounts.retainedHits});
 const unpaired=await compare('local-only-without-pair',localOnly,{realm:refuseLocal,ledger:ledger=>ledger.dropPairs()});
 assert.equal(unpaired.same.code,'HISTORY_VERSION_INCOMPATIBLE','HISTORY_PROOF_RETAINED_PAIR_ORACLE: a checkpoint without a pair was re-bound');
 assert.equal(unpaired.sameCounts.retainedHits,0,'HISTORY_PROOF_RETAINED_PAIR_ORACLE: a checkpoint without a pair was re-bound');
 emit('HISTORY-PROOF-RETAINED-WITHOUT-PAIR',{refused:!unpaired.same.ok,code:unpaired.same.code??null,retainedHits:unpaired.sameCounts.retainedHits});
 // Local faults after the proofs exist, in the state before that later write.
 resetTo(holding);
 const state=rows=>historyOf(rows,jobId),active=rows=>state(rows).entries.find(entry=>entry.id===state(rows).activeId);
 const root=rows=>{const entry=active(rows);return entry.projectReference?state(rows).entries.find(row=>row.id===entry.projectReference.checkpointId):entry;};
 const rootRecord=rows=>snapshotRow(rows,jobId,root(rows).id).value;
 const firstPart=rows=>rootRecord(rows).projectParts.entries.find(entry=>!entry.segments);
 const segment=rows=>rootRecord(rows).projectParts.entries.find(entry=>entry.segments&&entry.segments.length>1).segments[1];
 const replaceBlob=row=>{row.value.blob=corrupt(row.value.blob);};
 const removeRow=key=>rows=>{rows.get('meta').delete(key(rows));};
 const fileSha=async rows=>{const blob=snapshotRow(rows,jobId,active(rows).id).value.blob,snapshot=JSON.parse(gunzipSync(Buffer.from(await blob.arrayBuffer())).toString('utf8'));return snapshot.artifacts[0].sha256;};
 const checkpointFile=await fileSha(b.rows);
 assert.ok(root(b.rows).id!==active(b.rows).id&&Object.hasOwn(root(b.rows),'projectPartsSha256'),'HISTORY_PROOF_RETAINED_FIXTURE_ORACLE: the active checkpoint is a view reference to a state-form root');
 assert.ok(fileRow(b.rows,jobId,checkpointFile),'HISTORY_PROOF_RETAINED_FIXTURE_ORACLE: the active checkpoint\'s file is a retained History file');
 const faults={
  'local-active-snapshot-bytes':rows=>replaceBlob(snapshotRow(rows,jobId,active(rows).id)),
  'local-root-snapshot-bytes':rows=>replaceBlob(snapshotRow(rows,jobId,root(rows).id)),
  'local-root-part-bytes':rows=>replaceBlob(fileRow(rows,jobId,firstPart(rows).sha256)),
  'local-root-part-removed':removeRow(rows=>'recovery:'+jobId+':bytes:'+firstPart(rows).sha256),
  'local-root-segment-bytes':rows=>replaceBlob(fileRow(rows,jobId,segment(rows).sha256)),
  'local-checkpoint-file-bytes':rows=>replaceBlob(fileRow(rows,jobId,checkpointFile)),
  'local-checkpoint-file-removed':removeRow(()=>'recovery:'+jobId+':bytes:'+checkpointFile),
  'local-record-label':rows=>{snapshotRow(rows,jobId,active(rows).id).value.label='Edited local record label';},
  'local-manifest-stage':rows=>{active(rows).stage=2;},
  // The History manifest no longer retains a part (or one segment) of the
  // active checkpoint's root; its bytes row stays.
  'local-root-part-unretained':rows=>{const s=state(rows),part=firstPart(rows);s.retainedFileBytes-=s.files[part.sha256].byteSize;delete s.files[part.sha256];},
  'local-root-segment-unretained':rows=>{const s=state(rows),part=segment(rows);s.retainedFileBytes-=s.files[part.sha256].byteSize;delete s.files[part.sha256];},
  // A version off the active chain names a parent the manifest lacks.
  'local-manifest-missing-parent':rows=>{const chain=new Set([active(rows).id,root(rows).id]),entry=state(rows).entries.find(row=>!chain.has(row.id)&&row.parentId);entry.parentId='HISTORY-PROOF-MISSING-PARENT';}
 };
 assert.deepEqual(Object.keys(faults),[...RETAINED_FAULT_CASES]);
 for(const [label,fault] of Object.entries(faults)){
  const result=await compare(label,holding,{fault});
  emit('HISTORY-PROOF-RETAINED-FAULT-'+label,{refused:!result.same.ok,code:result.same.code??null,retainedHits:result.sameCounts.retainedHits});
 }
 // The checkpoint's History file damaged after the preparation's artifact-row
 // check (which reads the same bytes row): the re-binding's file re-hash, or
 // the cold read, is the first check to see it.
 const lateFaults={
  'local-checkpoint-file-bytes':rows=>replaceBlob(fileRow(rows,jobId,checkpointFile)),
  'local-checkpoint-file-removed':removeRow(()=>'recovery:'+jobId+':bytes:'+checkpointFile)};
 assert.deepEqual(Object.keys(lateFaults),[...RETAINED_LATE_FAULT_CASES]);
 for(const [label,damage] of Object.entries(lateFaults)){
  let damaged=0;
  const result=await compare('late-'+label,holding,{at:{point:'retained-start',change:(runtime,rows)=>{damage(rows);damaged++;return null;}}});
  assert.equal(damaged,2,'HISTORY_PROOF_RETAINED_FIXTURE_ORACLE late-'+label+': the file is damaged at the retained-checkpoint read of both workers');
  assert.equal(result.sameCounts.retainedHits,0,'HISTORY_PROOF_RETAINED_FILE_ORACLE late-'+label+': a checkpoint file damaged before the re-binding re-read it was re-bound');
  assert.equal(result.same.code,'HISTORY_FILE_INTEGRITY_FAILED','HISTORY_PROOF_RETAINED_FILE_ORACLE late-'+label+': a checkpoint file damaged before the re-binding re-read it was accepted');
  emit('HISTORY-PROOF-RETAINED-LATE-FAULT-'+label,{refused:!result.same.ok,code:result.same.code??null,retainedHits:result.sameCounts.retainedHits});
 }
 // Realm changes before the import, and right after the re-binding.
 const realms={'text-encoder':swaps.textEncoder,'hash-sha256-bytes':swaps.hashBytes,'json-parse':swaps.jsonParse,'decompression-stream':swaps.decompression,'blob-array-buffer':swaps.blobArrayBuffer,'engine-property':swaps.engineProperty,'schema-definition':swaps.schemaRefusesEarly};
 assert.deepEqual(Object.keys(realms),[...RETAINED_REALM_CASES]);
 for(const [label,realm] of Object.entries(realms)){
  const before=await compare('before-'+label,holding,{realm});
  assert.equal(before.sameCounts.retainedHits,0,'HISTORY_PROOF_RETAINED_INPUTS_ORACLE before-'+label+': a changed input re-bound the checkpoint');
  emit('HISTORY-PROOF-RETAINED-REALM-before-'+label,{refused:!before.same.ok,code:before.same.code??null,retainedHits:before.sameCounts.retainedHits});
  // Natives or validators changed after the re-binding are seen by the
  // verdict's last check.
  const rebound=await compare('rebound-'+label,holding,{at:{point:'retained-rebound',change:realm}});
  assert.equal(rebound.sameCounts.retainedHits,0,'HISTORY_PROOF_RETAINED_INPUTS_ORACLE rebound-'+label+': an input changed after the re-binding was not seen');
  emit('HISTORY-PROOF-RETAINED-REALM-rebound-'+label,{refused:!rebound.same.ok,code:rebound.same.code??null,retainedHits:rebound.sameCounts.retainedHits});
  const used=await compare('used-'+label,holding,{at:{point:'retained-verdict',change:realm}});
  assert.equal(used.sameCounts.retainedHits,1,'HISTORY_PROOF_RETAINED_FIXTURE_ORACLE used-'+label+': the change follows the re-binding');
  emit('HISTORY-PROOF-RETAINED-REALM-used-'+label,{refused:!used.same.ok,code:used.same.code??null,retainedHits:used.sameCounts.retainedHits});
 }
 // A validator change after the verdict that refuses every version by its
 // revision: left in place, or undone when the History loop reaches the
 // active version. The re-binding's validator checks never answer the History
 // loop's: its first entry walks the validators again, misses Tier 2 and
 // refuses that same first version as cold (no Tier 2 hit under the change).
 const afterVerdict={'schema-named':{point:'retained-verdict',change:swaps.schemaRefusesNamed},'schema-named-transient':{point:'retained-verdict',change:swaps.schemaRefusesNamed,until:{point:'history-entry',id:backupRecovery.activeId}}};
 assert.deepEqual(Object.keys(afterVerdict),[...RETAINED_AFTER_VERDICT_CASES]);
 for(const [label,at] of Object.entries(afterVerdict)){
  const result=await compare('after-verdict-'+label,holding,{at});
  assert.equal(result.sameCounts.retainedHits,1,'HISTORY_PROOF_RETAINED_FIXTURE_ORACLE after-verdict-'+label+': the change follows the re-binding');
  assert.ok(!result.same.ok&&/refuses revision \d+\./.test(result.same.message),'HISTORY_PROOF_RETAINED_FIXTURE_ORACLE after-verdict-'+label+': the named refusal');
  assert.equal(result.sameCounts.importHits,0,'HISTORY_PROOF_RETAINED_EQUIVALENCE_ORACLE after-verdict-'+label+': a Tier 2 hit after the validators changed');
  emit('HISTORY-PROOF-RETAINED-AFTER-VERDICT-'+label,{refused:true,code:result.same.code??null,retainedHits:result.sameCounts.retainedHits,importHits:result.sameCounts.importHits});
 }
}

// 14. Digests importPackage computes once and reuses (P3): the package
// project's digest (recovery check, then bindRestoredCandidates), its work
// digest (then the work comparison) and its retained source's payload digest
// (unless the project carries its own projectSha256), all from one canonical
// pass made at that payload digest, and the
// active version's work comparison (activation, then its source reference).
// Each reuse runs in the synchronous span of its computation, never across an
// await (a microtask queued at the computation has not run), and equals a
// fresh computation at the reuse. After a new version's preparation (an
// await) the work comparison is computed again, not reused. With the digest
// primitives changed between the package digests and the work comparison,
// the work is digested at its comparison. A native the package pass
// dispatches through, changed before it so that the change undoes itself
// within the pass (DIGEST_SPAN_SWAP_CASES), is seen by the pass's own check:
// the import equals the same import with every digest made at its site.
function digestSpans(runtime,between=null){
 const spans=new Map(),uses=[];
 runtime.__digestSpan={open(name){const span={closed:false};queueMicrotask(()=>{span.closed=true;});spans.set(name,span);},use(name,used,fresh){const span=spans.get(name);uses.push({name,sameTurn:Boolean(span)&&!span.closed,equal:Object.is(used,fresh())});},...(between?{between}:{})};
 return {uses,undo:()=>{delete runtime.__digestSpan;between?.undo();}};
}
// A change of the digest primitives made between the package digests and the
// work comparison, undone after the import: TextEncoder.prototype.encode
// replaced by a function returning the same bytes.
function benignEncoderChange(){
 let original=null;
 const between=()=>{if(original)return;original=Object.getOwnPropertyDescriptor(TextEncoder.prototype,'encode');const encode=original.value;Object.defineProperty(TextEncoder.prototype,'encode',{...original,value:function(text){return Reflect.apply(encode,this,[text]);}});};
 between.undo=()=>{if(original){Object.defineProperty(TextEncoder.prototype,'encode',original);original=null;}};
 return between;
}
// Changes armed at the clone of the package project's source location, which
// describeProjectSource makes right before the retained source's payload
// digest and the package pass, each undoing itself at its first use, and
// otherwise when the synchronous span of the package digests ends:
// TextEncoder.prototype.encode made an accessor whose captured value and
// writable the realm's Object.prototype supplies, encoding the first text
// holding the tampered note as the original once (a backup whose embedded
// project's note differs from its recovery version, its package digests
// recomputed); and Set.prototype.has answering false once for revision on the
// activation-field set (the untampered backup).
export const DIGEST_SPAN_SWAP_CASES=Object.freeze(['encoder-shadowed-accessor','set-has']);
const PACKAGE_PASS_ON='packageDigests=packageProjectDigestPair(project,packageDigestBaseline);if(packageDigests)';
function armAtSourceLocation(runtime,change){
 const state={armed:0,fired:0};let undo=null;
 runtime.__onImportReuse=point=>{if(point!=='source-location')return;undo?.();state.armed++;const current=undo=change(runtime,()=>{state.fired++;});queueMicrotask(()=>current());};
 return {state,undo(){undo?.();undo=null;delete runtime.__onImportReuse;}};
}
const encoderShadowSwap=(tampered,original)=>(runtime,fired)=>{
 const proto=runtime.TextEncoder.prototype,d=Object.getOwnPropertyDescriptor(proto,'encode'),encode=d.value,shadow=runtime.Object.prototype;let active=true;
 const undo=()=>{if(!active)return;active=false;Object.defineProperty(proto,'encode',d);delete shadow.value;delete shadow.writable;};
 const swapped=function(text){const value=String(text);if(active&&value.includes(tampered)){fired();undo();return Reflect.apply(encode,this,[value.replace(tampered,original)]);}return Reflect.apply(encode,this,[text]);};
 // Host-realm descriptor literals: the realm's Object.prototype supplies none of their fields.
 Object.defineProperty(shadow,'value',{value:encode,writable:true,enumerable:false,configurable:true});
 Object.defineProperty(shadow,'writable',{value:d.writable,writable:true,enumerable:false,configurable:true});
 Object.defineProperty(proto,'encode',{get(){return swapped;},set:undefined,enumerable:d.enumerable,configurable:true});
 return undo;
};
const setHasSwap=(runtime,fired)=>{
 const proto=runtime.Set.prototype,d=Object.getOwnPropertyDescriptor(proto,'has'),has=d.value;let active=true;
 const undo=()=>{if(active){active=false;Object.defineProperty(proto,'has',d);}};
 Object.defineProperty(proto,'has',{...d,value:function(key){if(active&&key==='revision'&&Reflect.apply(has,this,['historyActivationId'])&&Reflect.apply(has,this,['projectSha256'])){fired();undo();return false;}return Reflect.apply(has,this,[key]);}});
 return undo;
};
async function digestSpanSwaps(context){
 const {source,emit}=context;
 assert.equal(source.split(PACKAGE_PASS_ON).length,2,'HISTORY_PROOF_ANCHOR_ORACLE package-pass-on');
 const sites=source.replace(PACKAGE_PASS_ON,'packageDigests=null;if(packageDigests)');
 const b=browser(source),{store,page}=b;
 let p=await store.createProject({commandId:'HISTORY-PROOF-REUSE-SWAP'});const jobId=p.job.JOB_ID;
 const ORIGINAL='swap note ORIGINAL-0001',TAMPERED='swap note TAMPERED-0001';
 {const next=store.clone(p);next.vendorExtension=page.copy({note:'Exact '+ORIGINAL+' '+'retained vendor text '.repeat(300)});p=await store.writeProject(next,{expectedProjectRevision:p.revision});}
 for(const scrollY of [1,2])await store.saveCheckpoint(jobId,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,view:page.copy({activeStage:1,activeView:'Workflow',drafts:{},scrollX:0,scrollY}),label:'Saved view'});
 assert.equal((await exportOutcome(store,jobId)).ok,true,'HISTORY_PROOF_DIGEST_SPAN_FIXTURE_ORACLE: the swap fixture\'s minting export');
 const backup=await store.exportPackage(jobId),body=await backupBody(backup),ids=body.recovery.entries.map(entry=>entry.id);
 assert.equal(body.recovery.activeProjectSha256,body.packageManifest.projectSha256,'HISTORY_PROOF_DIGEST_SPAN_FIXTURE_ORACLE: the embedded project is the recovery active version');
 const tamperedBody=structuredClone(body);tamperedBody.project.vendorExtension.note=tamperedBody.project.vendorExtension.note.replace(ORIGINAL,TAMPERED);
 tamperedBody.packageManifest.projectSha256=store.projectSha256(page.copy(tamperedBody.project));
 const tampered=await encodeBackup(b.worker().realm,tamperedBody),held=copyRows(b.rows,page);
 const run=async(target,rows,blob,change)=>{
  for(const [name,data] of held)rows.set(name,new Map([...data].map(([key,value])=>[key,page.copy(value)])));
  let armed=null;const arm=realm=>{armed=armAtSourceLocation(realm.runtime,change);};
  if(target.workers.length)arm(target.worker().realm);else target.onWorker=arm;
  let outcome;try{outcome=await importOutcome(target,blob,jobId,ids);}finally{armed?.undo();target.onWorker=null;}
  return {outcome,state:{...armed.state}};
 };
 const cases={'encoder-shadowed-accessor':[tampered,encoderShadowSwap(TAMPERED,ORIGINAL)],'set-has':[backup,setHasSwap]};
 assert.deepEqual(Object.keys(cases),[...DIGEST_SPAN_SWAP_CASES]);
 for(const [label,[blob,change]] of Object.entries(cases)){
  // The proof-holding worker after the minting export, and a fresh worker
  // whose import digests at every site (the package pass disabled).
  const same=await run(b,b.rows,blob,change),control=browser(sites,new Map());const atSites=await run(control,control.rows,blob,change);
  assert.deepEqual(same.outcome,atSites.outcome,'HISTORY_PROOF_DIGEST_SPAN_NATIVES_ORACLE '+label+': a change the package pass dispatches through, undone within it, gave the import another outcome than digests at their sites');
  assert.equal(same.state.armed,1,'HISTORY_PROOF_DIGEST_SPAN_FIXTURE_ORACLE '+label+': the change is armed once at the source location\'s clone');
  assert.deepEqual(same.state,atSites.state,'HISTORY_PROOF_DIGEST_SPAN_NATIVES_ORACLE '+label+': the change fired elsewhere than with digests at their sites');
  if(label==='encoder-shadowed-accessor'){
   assert.equal(same.state.fired,1,'HISTORY_PROOF_DIGEST_SPAN_FIXTURE_ORACLE '+label+': the change fired at the payload digest');
   assert.deepEqual([same.outcome.ok,same.outcome.code,same.outcome.message],[false,'HISTORY_VERSION_MISMATCH','Backup active project does not match its recovery version.'],'HISTORY_PROOF_DIGEST_SPAN_NATIVES_ORACLE '+label+': the recovery check\'s refusal');
  }else{
   assert.deepEqual([same.outcome.ok,same.outcome.activeId,same.outcome.versions],[true,body.recovery.activeId,ids.length],'HISTORY_PROOF_DIGEST_SPAN_NATIVES_ORACLE '+label+': the backup\'s active version is activated');
  }
  emit('HISTORY-PROOF-DIGEST-SPAN-swap-'+label,{refused:!same.outcome.ok,code:same.outcome.code??null,activatedExisting:same.outcome.ok?same.outcome.activeId===body.recovery.activeId:false,changeFired:same.state.fired>0,equalToSiteDigests:true});
 }
}
// The parts-list digest memo under a self-undoing change of a native its
// computation dispatches through but historyProofInputsCurrent does not cover
// (Object, Array, their iterators), and under an in-place change of the list
// across the awaits before a reuse. A segmented root's two segments are listed
// in swapped order in the backup's recovery manifest (its snapshot body
// untouched); a one-shot Object.getOwnPropertyDescriptor change serves indices
// 0 and 1 of that segments array in the original order during the first parts
// digest, then restores itself. The proof-holding worker must import exactly as
// a control whose parts digests are each computed afresh (the parent): the
// poisoned first digest must not stand in at historyProofPartsRetained or the
// conflict check. And a microtask that swaps the segments in place once the
// first digest is held (foreign code that captured the list through an earlier
// replaced native) must not corrupt a reuse: the list is frozen.
export const PARTS_DIGEST_SWAP_CASES=Object.freeze(['baseline-native','captured-mutation']);
async function partsDigestSwaps(context){
 const {source,emit}=context;
 const SEGMENTED='closed-loop-recovery-project-parts/2',records=n=>({records:Array.from({length:1500+100*n},(_,i)=>({id:'HISTORY-PROOF-SEG-'+i,text:'Exact retained record '+i+' '+'.'.repeat(i%41)}))});
 const b=browser(source),{store,page}=b;
 let p=await store.createProject({commandId:'HISTORY-PROOF-REUSE-PARTS-SWAP'});const jobId=p.job.JOB_ID;
 for(const n of [1,2]){const next=store.clone(p);next.job.JOB_TITLE='Exact parts swap title '+n+' '+'retained title text '.repeat(300);next.vendorExtension=page.copy(records(n));p=await store.writeProject(next,{expectedProjectRevision:p.revision});await store.saveCheckpoint(jobId,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,view:page.copy({activeStage:1,activeView:'Workflow',drafts:{},scrollX:0,scrollY:n}),label:'Saved view'});}
 assert.equal((await exportOutcome(store,jobId)).ok,true,'HISTORY_PROOF_PARTS_DIGEST_SWAP_FIXTURE_ORACLE: the minting export');
 const backup=await store.exportPackage(jobId),body=await backupBody(backup),ids=body.recovery.entries.map(entry=>entry.id);
 const target=body.recovery.entries.find(entry=>!entry.projectReference&&entry.id!==body.recovery.activeId&&entry.projectParts?.schema===SEGMENTED&&entry.projectParts.entries.some(part=>part.segments?.length>=2));
 assert.ok(target,'HISTORY_PROOF_PARTS_DIGEST_SWAP_FIXTURE_ORACLE: a non-active segmented root with two segments');
 const partIndex=target.projectParts.entries.findIndex(part=>part.segments?.length>=2),seg0=target.projectParts.entries[partIndex].segments[0].sha256,seg1=target.projectParts.entries[partIndex].segments[1].sha256;
 const tamperedBody=structuredClone(body);{const segments=tamperedBody.recovery.entries.find(entry=>entry.id===target.id).projectParts.entries[partIndex].segments;[segments[0],segments[1]]=[segments[1],segments[0]];}
 const tampered=await encodeBackup(b.worker().realm,tamperedBody),held={rows:copyRows(b.rows,page),ledger:b.worker().realm.runtime.__historyProofLedger.save()};
 // Serves the tampered segments array's indices 0 and 1 in the original order
 // once, then restores Object.getOwnPropertyDescriptor.
 const gopdRemap=(t,fired)=>{
  const O=t.Object,d=Object.getOwnPropertyDescriptor(O,'getOwnPropertyDescriptor'),gopd=d.value;let active=true,served=0;
  const undo=()=>{if(active){active=false;Object.defineProperty(O,'getOwnPropertyDescriptor',d);}};
  Object.defineProperty(O,'getOwnPropertyDescriptor',{...d,value:function(target,key){if(active&&Array.isArray(target)&&target.length>=2&&target[0]?.sha256===seg1&&target[1]?.sha256===seg0&&(key==='0'||key==='1')){const r=Reflect.apply(gopd,O,[target,key==='0'?'1':'0']);if(++served===2){fired();undo();}return r;}return Reflect.apply(gopd,this,[target,key]);}});
  return undo;
 };
 // Each run is in the one proof-holding worker (its rows and ledger reset to
 // held), so the target is a Tier 2 candidate; memo on, then off (the parent).
 const run=async(blob,arm,memoOff)=>{
  for(const [name,data] of held.rows)b.rows.set(name,new Map([...data].map(([key,value])=>[key,page.copy(value)])));
  const t=b.worker().realm.runtime;t.__historyProofLedger.restore(held.ledger);if(memoOff)t.__noPartsMemo=true;
  const undo=arm(t);let outcome;try{outcome=await importOutcome(b,blob,jobId,ids);}finally{undo?.();delete t.__noPartsMemo;delete t.__partsDigest;delete t.__onImportReuse;}
  return outcome;
 };
 // baseline-native: a self-undoing Object change poisons the first digest; the
 // proof-holding worker must refuse exactly as it does with the memo off.
 {
  const armSwap=t=>{let undo=null;t.__onImportReuse=(where,id)=>{if(!undo&&where==='history-entry'&&id===target.id)undo=gopdRemap(t,()=>{});};return ()=>undo?.();};
  const same=await run(tampered,armSwap,false),control=await run(tampered,armSwap,true);
  assert.deepEqual(same,control,'HISTORY_PROOF_PARTS_DIGEST_SWAP_ORACLE baseline-native: a poisoned first parts digest stood in where the parent digests afresh');
  assert.equal(same.ok,false,'HISTORY_PROOF_PARTS_DIGEST_SWAP_ORACLE baseline-native: the tampered backup is refused');
  emit('HISTORY-PROOF-PARTS-SWAP-baseline-native',{refused:!same.ok,code:same.code??null,equalToParent:true});
 }
 // captured-mutation: once the target's first digest is held, a microtask
 // swaps its two segments in place. The list is frozen once digested, so the
 // swap is attempted and refused (a TypeError on the frozen list) and the list
 // still holds its original order after the import; the untampered backup
 // imports exactly as without the mutation.
 {
  const mutation={attempted:0,refused:0,applied:0,list:null};
  const armMutation=t=>{let done=false;t.__partsDigest=(digests,parts,value,fresh,served,held)=>{if(!done&&!held&&parts?.entries?.[partIndex]?.segments?.[0]?.sha256===seg0&&parts.entries[partIndex].segments[1]?.sha256===seg1&&parts.schema===SEGMENTED){done=true;const list=mutation.list=parts.entries[partIndex].segments;queueMicrotask(()=>{mutation.attempted++;try{[list[0],list[1]]=[list[1],list[0]];mutation.applied++;}catch(error){if(error?.name==='TypeError'&&Object.isFrozen(list))mutation.refused++;else throw error;}});}};return ()=>{};};
  const withMutation=await run(backup,armMutation,false),plain=await run(backup,()=>()=>{},false);
  const originalOrder=mutation.list?.[0]?.sha256===seg0&&mutation.list?.[1]?.sha256===seg1;
  assert.deepEqual([mutation.attempted,mutation.refused,mutation.applied,originalOrder],[1,1,0,true],'HISTORY_PROOF_PARTS_DIGEST_SWAP_ORACLE captured-mutation: the in-place swap of the digested list was not attempted and refused, or the list lost its order');
  assert.deepEqual(withMutation,plain,'HISTORY_PROOF_PARTS_DIGEST_SWAP_ORACLE captured-mutation: an in-place change of a frozen list across an await changed the import');
  assert.equal(withMutation.ok,true,'HISTORY_PROOF_PARTS_DIGEST_SWAP_ORACLE captured-mutation: the untampered backup imports');
  emit('HISTORY-PROOF-PARTS-SWAP-captured-mutation',{refused:!withMutation.ok,code:withMutation.code??null,equalToUnmutated:true,mutationRefused:true});
 }
}
async function digestSpansSection(context){
 const {source,emit}=context;
 const b=browser(source),{jobId}=await fixture(b);
 assert.equal((await exportOutcome(b.store,jobId)).ok,true,'HISTORY_PROOF_DIGEST_SPAN_FIXTURE_ORACLE: the minting export');
 // P4: each parts-list digest an operation holds, observed with a fresh
 // computation at every call; a hit is a call the operation's held digest
 // answered (it digested nothing itself), and a conflict reuse a conflict check
 // whose own condition chose the held digest.
 const partsCalls=[],pairInputReuses=[],conflictCalls=[];
 const spanImport=async(label,blob,expected,between=null)=>{
  const ids=(await backupBody(blob)).recovery.entries.map(entry=>entry.id),before=copyRows(b.rows,b.page),worker=b.worker().realm.runtime,spans=digestSpans(worker,between),calls=[],conflicts=[];let same;
  worker.__partsDigest=(digests,parts,value,fresh,hit)=>{calls.push({digests,hit,equal:value===fresh()});};
  // The conflict check: a fresh computation in its own turn, and whether the
  // operation's digest stood in for it.
  worker.__conflictDigest=(digests,value,fresh,reused)=>{conflicts.push({digests,reused,equal:value===fresh()});};
  try{same=await importOutcome(b,blob,jobId,ids);}finally{spans.undo();delete worker.__partsDigest;delete worker.__conflictDigest;}
  assert.ok(calls.every(call=>call.equal),'HISTORY_PROOF_PARTS_DIGEST_ORACLE '+label+': a parts digest differs from a fresh computation');
  assert.ok(conflicts.every(call=>call.equal)&&conflicts.every(call=>calls.length&&call.digests===calls[0].digests),'HISTORY_PROOF_PARTS_DIGEST_ORACLE '+label+': the conflict check\'s parts digest differs from a fresh computation, or came from another operation');
  // Every reuse ran in its computation's span and equals a fresh digest.
  for(const use of spans.uses){
   assert.equal(use.sameTurn,true,'HISTORY_PROOF_DIGEST_SPAN_ORACLE '+label+' '+use.name+': a digest was reused across an await');
   assert.equal(use.equal,true,'HISTORY_PROOF_DIGEST_SPAN_ORACLE '+label+' '+use.name+': a reused digest differs from a fresh computation');
  }
  partsCalls.push(calls);conflictCalls.push(conflicts);
  const fresh=browser(source,before);fresh.onWorker=realm=>{if(between)realm.runtime.__digestSpan={open(){},use(){},between};};
  let other;try{other=await importOutcome(fresh,blob,jobId,ids);}finally{between?.undo();}
  assert.deepEqual(same,other,'HISTORY_PROOF_DIGEST_SPAN_EQUIVALENCE_ORACLE '+label+': the import differs from a fresh cold import');
  assert.equal(same.ok,true,'HISTORY_PROOF_DIGEST_SPAN_FIXTURE_ORACLE '+label);
  pairInputReuses.push(...spans.uses.filter(use=>use.name==='pair-inputs'));
  const count=name=>spans.uses.filter(use=>use.name===name).length;
  assert.deepEqual({sourcePayload:count('source-payload'),packagePass:count('package-pass'),packageProject:count('package-project'),activeWork:count('active-work'),packageWork:count('package-work')},expected,'HISTORY_PROOF_DIGEST_SPAN_REUSE_ORACLE '+label+': the digests reused');
  emit('HISTORY-PROOF-DIGEST-SPAN-'+label,{sourcePayloadReuses:count('source-payload'),packagePassReuses:count('package-pass'),packageProjectReuses:count('package-project'),activeWorkReuses:count('active-work'),packageWorkReuses:count('package-work'),sameTurn:true,equal:true});
 };
 // The backup's active version is the package project: it is activated.
 await spanImport('activated',await b.store.exportPackage(jobId),{sourcePayload:1,packagePass:1,packageProject:1,activeWork:1,packageWork:1});
 // The digest primitives changed between the sites: the work is digested at
 // its comparison (the import, whose proofs were used, is then redone cold).
 // packageProject is reused once, in the first (proof) run; the cold redo
 // under the changed primitive digests afresh and caches no fallback.
 await spanImport('primitive-changed',await b.store.exportPackage(jobId),{sourcePayload:1,packagePass:1,packageProject:1,activeWork:2,packageWork:0},benignEncoderChange());
 // An embedded project carrying its own projectSha256: the retained source's
 // payload digest (of the project as parsed) is computed at its site.
 {const body=await backupBody(await b.store.exportPackage(jobId));body.project.projectSha256=body.packageManifest.projectSha256;await spanImport('own-project-digest',await encodeBackup(b.worker().realm,body),{sourcePayload:0,packagePass:1,packageProject:1,activeWork:1,packageWork:1});}
 // A file stored after the last checkpoint: the package's files differ from
 // its active version's, so the import prepares a new version (an await).
 {let p=await b.store.readProject(jobId);const next=b.store.clone(p);await storeFile(b.page,next,{stage:1,filename:'span.txt',text:'Exact Stage 1 file span.\n',commandId:'HISTORY-PROOF-REUSE-span'});}
 await spanImport('new-version',await b.store.exportPackage(jobId),{sourcePayload:1,packagePass:1,packageProject:1,activeWork:0,packageWork:1});
 // P4: one operation's digests per import, never another's; every digest
 // used equals a fresh computation; each list is digested once and its digest
 // reused by the later checks of the same import.
 const maps=partsCalls.map(calls=>new Set(calls.map(call=>call.digests)));
 for(const [index,set] of maps.entries())assert.equal(set.size,1,'HISTORY_PROOF_PARTS_DIGEST_ORACLE import '+index+': parts digests of more than one operation');
 assert.notEqual([...maps[0]][0],[...maps[1]][0],'HISTORY_PROOF_PARTS_DIGEST_ORACLE: two imports shared parts digests');
 assert.ok(partsCalls.flat().every(call=>call.equal),'HISTORY_PROOF_PARTS_DIGEST_ORACLE: a parts digest differs from a fresh computation');
 const hits=partsCalls.map(calls=>calls.filter(call=>call.hit).length),pairInputs=pairInputReuses.length,conflictReuses=conflictCalls.map(calls=>calls.filter(call=>call.reused).length);
 assert.ok(hits.every(count=>count>0),'HISTORY_PROOF_PARTS_DIGEST_REUSE_ORACLE: a parts list was digested again in the same import');
 assert.ok(conflictReuses.every(count=>count>0),'HISTORY_PROOF_PARTS_DIGEST_REUSE_ORACLE: the conflict check never reused a parts digest under confirmed natives');
 assert.ok(pairInputs>0&&pairInputReuses.every(use=>use.sameTurn&&use.equal),'HISTORY_PROOF_PARTS_DIGEST_REUSE_ORACLE: a Tier 2 hit sharing its root proof\'s captures checked them twice');
 emit('HISTORY-PROOF-PARTS-DIGEST-ONCE',{imports:partsCalls.length,operationsPerImport:1,distinctAcrossImports:true,hits,conflictReuses,equal:true,pairInputReuses:pairInputs,sameTurn:true});
 await digestSpanSwaps(context);
 await partsDigestSwaps(context);
}

// 15. Tier 1.5: an archived root whose root proof matches, but which no pair
// proof serves (the journey's versions from before a reload, which only an
// export proved), is restored from its re-hashed bytes and digested as cold,
// skips only its static check when those digests equal its proof's, and its
// pair check runs as cold and mints its pair only when it passes. In one proof-holding worker without pairs, the happy
// import, faults whose pair check (or descriptor) refuses, realm changes
// before the import and at the restore of the first such root, and a pair
// derived in the future all import exactly as a fresh worker's cold import;
// a refused version holds no pair or proof afterwards in either worker. (A
// pair a check mints in the import may serve a later version of it, Tier 2.)
export const RESTORED_FAULT_CASES=Object.freeze({'retired-file-removed':'HISTORY_FILE_INTEGRITY_FAILED','manifest-label':'HISTORY_VERSION_MISMATCH','recovery-refusal':'HISTORY_VERSION_INCOMPATIBLE','segment-member-relabeled':'HISTORY_VERSION_MISMATCH','segment-count':'HISTORY_VERSION_MISMATCH','project-bytes':'HISTORY_VERSION_MISMATCH'});
// A saved view nested DEEP_VIEW_DEPTH deep, added to an archived view
// reference's snapshot: deeper than the store's recursive credential scan
// reaches where it runs unoptimized (about 2300 levels), as in a fresh worker,
// which runs it at the snapshot's decode (decodedCredentialFact), before the
// read's own checks (a page-realm store never runs it there), and within what
// JSON.parse, the canonical digest and this verifier's encoder handle. With
// the entry's view digest unchanged (mismatch), recomputed (valid, which then
// conflicts with the retained version) and recomputed into a store holding no
// rows (valid-new-store), every realm refuses with the cold code, or accepts
// (null), exactly as a cold page-realm store.
export const DEEP_VIEW_DEPTH=5000;
export const DEEP_VIEW_CASES=Object.freeze({'mismatch':'HISTORY_VERSION_MISMATCH','valid':'IMMUTABLE_HISTORY_CONFLICT','valid-new-store':null});
export const RESTORED_REALM_CASES=Object.freeze(['text-encoder','hash-sha256-bytes','json-parse','decompression-stream','blob-array-buffer','engine-property','schema-definition']);
export const ACTIVE_FAULT_CASES=Object.freeze(['active-snapshot-member','active-part-member','active-manifest-label','active-segment-member','active-segment-count']);
// A restored value bound to its proof only by natives seen unchanged around
// its awaited restore: a change made after provenImportRoot that undoes
// itself within the restore (archived roots, a minted pair and a later
// unchanged import, the active root), and a pair of such changes that
// restores the digest pass's input (natives must be checked before it).
export const UNBOUND_CASES=Object.freeze(['archived','mint','mint-unchanged','active','digest-input']);
// The IMMUTABLE_HISTORY_CONFLICT check under a change of the parts list's
// canonical text made at the first restored root (left, or undone at the next entry).
export const CONFLICT_CASES=Object.freeze(['parts-text-encoder','parts-text-encoder-transient']);
const ownLedger=runtime=>runtime.__historyProofLedger;
const pairKeysOf=runtime=>Array.from(ownLedger(runtime).pairList(),pair=>pair.projectSha256+':'+pair.descriptorsSha256).sort();
const proofIdsOf=runtime=>new Set(ownLedger(runtime).roots().map(proof=>proof.id));
// One case three ways over copies of the same rows: in the proof-holding
// worker of b (rows and ledger reset to held, then ledger applied), in a fresh
// worker, and in a cold page-realm store, which holds and uses no proof at all
// (a fresh worker's own prior read can mint proofs its History loop then
// uses). realm: a change applied to each before its import; at: a change made
// once at one point of each import (at.point, default the restore of root
// at.id), undone at at.until when given. Natives may be shared by every realm
// of this process: each runtime's change is applied, used and undone in turn.
async function importThreeWays(b,source,{held,blob,jobId,entryIds,realm=null,at=null,ledger=null}){
 for(const [name,data] of held.rows)b.rows.set(name,new Map([...data].map(([key,value])=>[key,b.page.copy(value)])));
 const worker=b.worker().realm.runtime;ownLedger(worker).restore(held.ledger);ledger?.(ownLedger(worker));
 const before=copyRows(b.rows,b.page),undos=[],apply=runtime=>{
  if(realm)undos.push(realm(runtime));
  if(at){const point=at.point||'restore-rebound';let applied=false,undo=null;runtime.__onImportReuse=(where,id)=>{if(!applied&&where===point&&(at.id===undefined||id===at.id)){applied=true;undo=at.change(runtime);}else if(undo&&at.until&&where===at.until.point&&id===at.until.id){undo();undo=null;}};undos.push(()=>{undo?.();undo=null;delete runtime.__onImportReuse;});}
 };
 const undoAll=()=>{for(const undo of undos.splice(0).reverse())undo?.();};
 b.resetCounts();let same,other,cold,fresh;
 try{apply(worker);same=await importOutcome(b,blob,jobId,entryIds);}finally{undoAll();}
 const sameCounts={...b.counts(),restoredRootIds:[...b.counts().restoredRootIds],importHitIds:[...b.counts().importHitIds]},samePairs=pairKeysOf(worker),sameProofs=proofIdsOf(worker);
 // The fresh worker writes into the rows it is given: it gets a copy.
 try{fresh=browser(source,copyRows(before,b.page),{onWorker:realm||at?runtime=>apply(runtime.runtime):null});other=await importOutcome(fresh,blob,jobId,entryIds);}finally{undoAll();}
 try{const page=coldCopy(before,source);apply(page.runtime);cold=asWorkerFrame(await importOutcome({rows:page.rows,store:page.store,page},blob,jobId,entryIds));}finally{undoAll();}
 return {same,other,cold,sameCounts,freshCounts:{...fresh.counts(),restoredRootIds:[...fresh.counts().restoredRootIds]},samePairs,freshPairs:pairKeysOf(fresh.worker().realm.runtime),sameProofs,freshProofs:proofIdsOf(fresh.worker().realm.runtime),worker};
}
// A page-realm refusal as the production worker's error frame carries it: a
// missing code becomes STORAGE_OPERATION_FAILED, and only string issues pass.
const asWorkerFrame=outcome=>outcome.ok?outcome:{...outcome,code:outcome.code||'STORAGE_OPERATION_FAILED',issues:Array.isArray(outcome.issues)&&outcome.issues.every(issue=>typeof issue==='string')?outcome.issues:null};
const assertImportsAsCold=(label,result,orCold=null)=>{
 if(orCold&&isDeepStrictEqual(result.same,orCold))return;
 assert.deepEqual(result.same,result.cold,'HISTORY_PROOF_TIER15_EQUIVALENCE_ORACLE '+label+': a proof-holding worker must import exactly as a cold page-realm store');
 assert.deepEqual(result.same,result.other,'HISTORY_PROOF_TIER15_EQUIVALENCE_ORACLE '+label+': a proof-holding worker must import exactly as a fresh worker');
};
// Roots whose vendor note, a retained part of each, names its write; the
// static and derived checks never read it.
const VENDOR_NOTE='Exact vendor note ';
async function noteFixture(b){
 const {store,page}=b;let p=await store.createProject({commandId:'HISTORY-PROOF-REUSE-NOTE'});const jobId=p.job.JOB_ID;
 const write=async n=>{const next=store.clone(p);next.vendorExtension=page.copy({note:VENDOR_NOTE+n+' '+'retained vendor text '.repeat(300)});p=await store.writeProject(next,{expectedProjectRevision:p.revision});};
 const save=async n=>store.saveCheckpoint(jobId,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,view:page.copy({activeStage:1,activeView:'Workflow',drafts:{},scrollX:0,scrollY:n}),label:'Saved view'});
 await write(1);await save(1);await write(2);await save(2);
 return {jobId,write:async n=>{p=await store.readProject(jobId);await write(n);}};
}
const hasNotePart=entry=>Boolean(entry?.projectParts?.entries.some(part=>JSON.stringify(part.path)==='["vendorExtension","note"]'));
// The state the Tier 1.5 sections share: one proof-holding worker after the
// minting export (importFixture), its rows and ledger saved in holding, and the
// import without pairs (in that worker, a fresh worker and a cold page-realm
// store) whose restored roots later cases name. A verifier run computes it once,
// in the first of these sections it runs. Every section resets the worker's rows
// and ledger to holding before each of its cases (compare, importThreeWays), so
// a write an earlier section makes on the shared worker (activeRootsSection
// writes, exports and imports a further backup on it) never carries into another
// section, and a section run alone (an intended fault) sees the same held state a
// complete run gives it.
function restoredContext(context){
 return context.shared.restored??=(async()=>{
  const {source}=context;
  const b=browser(source),{jobId,retired,backup,body,recovery,ids,rootCount}=await importFixture(b);
  const ledgerOf=ownLedger,holding={rows:copyRows(b.rows,b.page),ledger:ledgerOf(b.worker().realm.runtime).save()};
  const MARK='Exact retained History title 2 ';
  const refuseMarked=runtime=>{runtime.__recoveryRefusal=project=>String(project?.job?.JOB_TITLE||'').startsWith(MARK);return ()=>{delete runtime.__recoveryRefusal;};};
  // The root titled MARK: its title is a retained part of its snapshot.
  const titleOf=async entry=>{const {snapshot}=await snapshotMember(body,entry.id),part=snapshot.projectParts?.entries.find(row=>JSON.stringify(row.path)==='["job","JOB_TITLE"]'),member=part&&body.artifacts.find(a=>a.archiveKind==='RECOVERY_BYTES'&&a.sha256===part.sha256);return member?JSON.parse(Buffer.from(member.base64,'base64').toString('utf8')):snapshot.project?.job?.JOB_TITLE;};
  let marked=null;for(const entry of recovery.entries.filter(row=>!row.projectReference&&row.id!==recovery.activeId))if(String(await titleOf(entry)||'').startsWith(MARK))marked=entry;
  // A case: the backup (edited or not) imported in the proof-holding worker
  // without pairs (or with them shifted), in a fresh worker and in a cold
  // page-realm store, a realm change before the import in each, or at one
  // root's restore in each (importThreeWays).
  // orCold: a second acceptable cold outcome (the change made from the start).
  const compare=async(label,blob,{realm=null,at=null,ledger=ledger=>ledger.dropPairs(),held=holding,entryIds=ids,orCold=null}={})=>{
   const result=await importThreeWays(b,source,{held,blob,jobId,entryIds,realm,at,ledger});
   assertImportsAsCold(label,result,orCold);
   return result;
  };
  const happy=await compare('without-pairs',backup);
  const restoredIds=happy.sameCounts.restoredRootIds,nonActiveRoots=recovery.entries.filter(entry=>!entry.projectReference&&entry.id!==recovery.activeId).map(entry=>entry.id);
  return {b,jobId,retired,backup,body,recovery,ids,rootCount,ledgerOf,holding,refuseMarked,titleOf,marked,compare,happy,restoredIds,nonActiveRoots};
 })();
}
async function restoredRootsSection(context){
 const {source,emit}=context;
 const {b,jobId,retired,backup,body,recovery,ids,rootCount,ledgerOf,holding,refuseMarked,titleOf,marked,compare,happy,restoredIds,nonActiveRoots}=await restoredContext(context);
 assert.equal(happy.same.ok,true,'HISTORY_PROOF_TIER15_FIXTURE_ORACLE: the import without pairs succeeds');
 assert.ok(nonActiveRoots.every(id=>restoredIds.includes(id)),'HISTORY_PROOF_TIER15_HIT_ORACLE: every archived proven root without a pair is restored under its root proof');
 assert.ok(happy.samePairs.length>0,'HISTORY_PROOF_TIER15_FIXTURE_ORACLE: the pair checks mint pairs');
 assert.deepEqual(happy.samePairs,happy.freshPairs,'HISTORY_PROOF_TIER15_MINT_ORACLE: the pair checks mint exactly the pairs a cold import mints');
 emit('HISTORY-PROOF-TIER15-WITHOUT-PAIRS',{restoredRoots:happy.sameCounts.restoredRoots,roots:rootCount,importHits:happy.sameCounts.importHits,coldRoots:happy.sameCounts.coldRoots,pairsMinted:happy.samePairs.length,identical:true});
 // Faults whose pair check (or descriptor check) refuses; the refused version
 // keeps no pair or proof in either worker.
 assert.ok(marked,'HISTORY_PROOF_TIER15_FIXTURE_ORACLE: the root refused by its recovery compatibility');
 const edited=async edit=>{const copy=plain(body);await edit(copy);return encodeBackup(b.worker().realm,copy);};
 // A segmented (/2) root whose record array spans more than one segment: its
 // second segment, a projectBytes fault of its /2 entry.
 const segTarget=recovery.entries.find(entry=>!entry.projectReference&&entry.id!==recovery.activeId&&entry.projectParts?.schema===SEGMENTED&&entry.projectParts.entries.some(part=>part.segments&&part.segments.length>1));
 assert.ok(segTarget&&restoredIds.includes(segTarget.id),'HISTORY_PROOF_TIER15_FIXTURE_ORACLE: a restored segmented root with a multi-segment record array');
 const segOf=copy=>copy.recovery.entries.find(entry=>entry.id===segTarget.id).projectParts.entries.find(part=>part.segments&&part.segments.length>1).segments[1];
 const faults={
  'retired-file-removed':{blob:await edited(async copy=>{removeMember(copy,a=>a.archiveKind==='RECOVERY_BYTES'&&a.sha256===retired.sha256);copy.recovery.retainedFileBytes-=copy.recovery.files[retired.sha256].byteSize;delete copy.recovery.files[retired.sha256];})},
  'manifest-label':{blob:await edited(copy=>{copy.recovery.entries.find(entry=>entry.id===nonActiveRoots[1]).label='Edited backup label';})},
  'recovery-refusal':{blob:backup,realm:refuseMarked},
  // The second segment relabelled (a retained part no longer named), its
  // segment count raised, and the /2 entry's declared projectBytes raised: each
  // refused exactly as a cold store, never at the Tier 1.5 restore itself (every
  // archive member is hashed at intake and a root's part list and declared
  // bytes are bound to its snapshot): the relabelled segment, which other
  // versions still name by its old digest, before the History loop by the
  // archive's part-size check (no root restored); the segment count and the
  // declared bytes by the segmented root's own read, before its restore, once
  // the archived root before it was restored under its proof.
  'segment-member-relabeled':{blob:await edited(async copy=>{const part=segOf(copy),member=copy.artifacts.find(a=>a.archiveKind==='RECOVERY_BYTES'&&a.sha256===part.sha256),bytes=Buffer.concat([Buffer.from(member.base64,'base64'),Buffer.from(' ')]);const info=copy.recovery.files[part.sha256];delete copy.recovery.files[part.sha256];const sha256=await setMemberBytes(b.worker().realm,copy,member,bytes);member.filename=sha256+'.bin';member.artifactId='RECOVERY-BYTES-'+sha256;const row=copy.packageManifest.artifacts.find(a=>a.sha256===sha256);Object.assign(row,{artifactId:member.artifactId,filename:member.filename});copy.recovery.files[sha256]={...info,byteSize:bytes.length};copy.recovery.retainedFileBytes+=bytes.length-info.byteSize;part.sha256=sha256;part.byteSize=bytes.length;})},
  'segment-count':{blob:await edited(copy=>{segOf(copy).count++;})},
  'project-bytes':{blob:await edited(copy=>{copy.recovery.entries.find(entry=>entry.id===segTarget.id).projectBytes++;})}
 };
 assert.deepEqual(Object.keys(faults),Object.keys(RESTORED_FAULT_CASES));
 for(const [label,{blob,realm}] of Object.entries(faults)){
  const result=await compare(label,blob,{realm});
  assert.equal(result.same.code,RESTORED_FAULT_CASES[label],'HISTORY_PROOF_TIER15_PAIR_CHECK_ORACLE '+label+': the refusal of the cold checks (the pair check of a restored root runs as cold)');
  assert.deepEqual(result.samePairs,result.freshPairs,'HISTORY_PROOF_TIER15_MINT_ORACLE '+label+': the pairs held after the import differ from a cold import\'s');
  if(label==='recovery-refusal'){
   assert.ok(result.sameCounts.restoredRootIds.includes(marked.id),'HISTORY_PROOF_TIER15_FIXTURE_ORACLE: the refused root is restored under its proof');
   assert.ok(!result.sameProofs.has(marked.id)&&!result.freshProofs.has(marked.id),'HISTORY_PROOF_TIER15_MINT_ORACLE: the refused root keeps a proof');
  }
  emit('HISTORY-PROOF-TIER15-FAULT-'+label,{refused:!result.same.ok,code:result.same.code??null,restoredRoots:result.sameCounts.restoredRoots,neverMinted:true});
 }
 // A saved view nested deeper than the decode's credential scan reaches
 // (DEEP_VIEW_CASES): a classification the scan cannot complete is no fact,
 // and the read's own checks decide, exactly as cold.
 {
  const target=recovery.entries.find(entry=>entry.projectReference&&entry.id!==recovery.activeId);
  assert.ok(target,'HISTORY_PROOF_TIER15_FIXTURE_ORACLE: an archived view reference');
  const deepBackup=valid=>edited(async copy=>{
   const {member,snapshot}=await snapshotMember(copy,target.id);let nested=1;for(let level=0;level<DEEP_VIEW_DEPTH;level++)nested={a:nested};snapshot.view={...snapshot.view,nested};
   const bytes=Buffer.from(await (await encodeBackup(b.worker().realm,snapshot)).arrayBuffer()),entry=copy.recovery.entries.find(row=>row.id===target.id);
   copy.recovery.compressedProjectBytes+=bytes.length-entry.byteSize;entry.sha256=await setMemberBytes(b.worker().realm,copy,member,bytes);entry.byteSize=bytes.length;
   if(valid)entry.viewSha256=b.worker().realm.runtime.closedLoopHash.sha256Value(b.worker().realm.copy(snapshot.view));
  });
  const validBlob=await deepBackup(true),noRows={rows:new Map([...holding.rows].map(([name])=>[name,new Map()])),ledger:holding.ledger};
  const deep={'mismatch':{blob:await deepBackup(false)},'valid':{blob:validBlob},'valid-new-store':{blob:validBlob,held:noRows}};
  assert.deepEqual(Object.keys(deep),Object.keys(DEEP_VIEW_CASES));
  for(const [label,{blob,held=holding}] of Object.entries(deep)){
   const result=await compare('deep-view-'+label,blob,{held}),expected=DEEP_VIEW_CASES[label];
   assert.ok(result.same.ok===(expected===null)&&(result.same.code??null)===expected,'HISTORY_PROOF_TIER15_DEEP_VIEW_ORACLE '+label+': the outcome of the cold checks ('+(expected||'accepted')+')');
   emit('HISTORY-PROOF-TIER15-DEEP-VIEW-'+label,{refused:!result.same.ok,code:result.same.code??null,depth:DEEP_VIEW_DEPTH,identical:true});
  }
 }
 // A pair derived in the future (the worker's clock reads earlier): Tier 2
 // carries nothing and each root is restored under its proof.
 {
  const result=await compare('pair-derived-in-the-future',backup,{ledger:ledger=>ledger.shiftPairDerivedAt(3600000)});
  assert.equal(result.same.ok,true,'HISTORY_PROOF_TIER15_FIXTURE_ORACLE: the import with pairs derived in the future succeeds');
  assert.ok(nonActiveRoots.every(id=>result.sameCounts.restoredRootIds.includes(id)),'HISTORY_PROOF_TIER15_HIT_ORACLE: a root with a pair derived in the future is restored under its proof');
  emit('HISTORY-PROOF-TIER15-PAIR-DERIVED-IN-THE-FUTURE',{restoredRoots:result.sameCounts.restoredRoots,importHits:result.sameCounts.importHits,identical:true});
 }
 // Realm changes before the import, and at the restore of the first such
 // root after its re-binding. A proof minted before a change no longer
 // serves: the worker restores under a proof exactly the roots a fresh
 // worker does, whose proofs this import minted after the change (here, the
 // prior's checkpoint root read cold).
 const realms={'text-encoder':swaps.textEncoder,'hash-sha256-bytes':swaps.hashBytes,'json-parse':swaps.jsonParse,'decompression-stream':swaps.decompression,'blob-array-buffer':swaps.blobArrayBuffer,'engine-property':swaps.engineProperty,'schema-definition':swaps.schemaRefusesEarly};
 assert.deepEqual(Object.keys(realms),[...RESTORED_REALM_CASES]);
 for(const [label,realm] of Object.entries(realms)){
  const before=await compare('before-'+label,backup,{realm});
  assert.deepEqual(before.sameCounts.restoredRootIds,before.freshCounts.restoredRootIds,'HISTORY_PROOF_TIER15_INPUTS_ORACLE before-'+label+': a root was restored under a proof whose inputs changed');
  emit('HISTORY-PROOF-TIER15-REALM-before-'+label,{refused:!before.same.ok,code:before.same.code??null,restoredAsFresh:true});
  const at=await compare('rebound-'+label,backup,{at:{id:restoredIds[0],change:realm}});
  assert.deepEqual(at.sameCounts.restoredRootIds,at.freshCounts.restoredRootIds,'HISTORY_PROOF_TIER15_INPUTS_ORACLE rebound-'+label+': a root restored after a change of its inputs used its proof');
  emit('HISTORY-PROOF-TIER15-REALM-rebound-'+label,{refused:!at.same.ok,code:at.same.code??null,restoredAsFresh:true});
 }
}
// 16. The active version (P2), from the Tier 1.5 state (restoredContext).
async function activeRootsSection(context){
 const {source,emit}=context;
 const {b,jobId,retired,backup,body,recovery,ids,rootCount,ledgerOf,holding,refuseMarked,titleOf,marked,compare,happy,restoredIds,nonActiveRoots}=await restoredContext(context);
 // The active version (P2): never a Tier 2 hit, it is restored from its
 // stored bytes, and a proven root of it (the active root, or a view
 // reference's root that Tier 2 left undecoded) is restored under its proof.
 // With the pairs of a same-session import, for a view reference and for a
 // root; under faults of the active version's bytes and descriptor and realm
 // changes before the import and at its restore it imports exactly as cold.
 const activeRootOf=(entries,id)=>{const entry=entries.find(row=>row.id===id);return entry.projectReference?entry.projectReference.checkpointId:entry.id;};
 const keepPairs=()=>{};
 {
  const result=await compare('active-reference',backup,{ledger:keepPairs}),root=activeRootOf(recovery.entries,recovery.activeId);
  assert.ok(recovery.entries.find(entry=>entry.id===recovery.activeId).projectReference,'HISTORY_PROOF_ACTIVE_FIXTURE_ORACLE: the active version is a view reference');
  assert.ok(result.same.ok&&result.sameCounts.importHitIds.includes(root),'HISTORY_PROOF_ACTIVE_FIXTURE_ORACLE: the active version\'s root is a Tier 2 hit');
  assert.ok(result.sameCounts.restoredRootIds.includes(root),'HISTORY_PROOF_ACTIVE_HIT_ORACLE: the active view reference\'s root is restored under its proof');
  assert.ok(!result.sameCounts.importHitIds.includes(recovery.activeId),'HISTORY_PROOF_TIER2_ACTIVE_ORACLE: the active version took a Tier 2 hit');
  emit('HISTORY-PROOF-ACTIVE-REFERENCE',{activeRootRestored:true,restoredRoots:result.sameCounts.restoredRoots,identical:true});
 }
 // A later write: the active version of the next backup is a root.
 for(const [name,data] of holding.rows)b.rows.set(name,new Map([...data].map(([key,value])=>[key,b.page.copy(value)])));ledgerOf(b.worker().realm.runtime).restore(holding.ledger);
 {let p=await b.store.readProject(jobId);const next=b.store.clone(p);next.job.JOB_TITLE=retainedText('active root');next.vendorExtension=b.page.copy(retainedRecords(7));await b.store.writeProject(next,{expectedProjectRevision:p.revision});}
 assert.equal((await exportOutcome(b.store,jobId)).ok,true,'HISTORY_PROOF_ACTIVE_FIXTURE_ORACLE: the export after a later write');
 const rootBackup=await b.store.exportPackage(jobId),rootBody=await backupBody(rootBackup),rootRecovery=rootBody.recovery,activeRoot=rootRecovery.entries.find(entry=>entry.id===rootRecovery.activeId);
 // One same-session import first-uses the written root and proves its pair:
 // in the state after it, every proof the next imports use predates them.
 await b.store.importPackage(rootBackup);
 const rootHolding={rows:copyRows(b.rows,b.page),ledger:ledgerOf(b.worker().realm.runtime).save()};
 assert.ok(!activeRoot.projectReference&&activeRoot.projectParts,'HISTORY_PROOF_ACTIVE_FIXTURE_ORACLE: the active version is a root with retained parts');
 const rootIds=rootRecovery.entries.map(entry=>entry.id);
 const activeCompare=(label,blob,options={})=>compare(label,blob,{ledger:keepPairs,held:rootHolding,entryIds:rootIds,...options}).then(result=>{assert.ok(!result.sameCounts.importHitIds.includes(rootRecovery.activeId),'HISTORY_PROOF_TIER2_ACTIVE_ORACLE '+label+': the active version took a Tier 2 hit');return result;});
 {
  const result=await activeCompare('active-root',rootBackup);
  assert.equal(result.same.ok,true,'HISTORY_PROOF_ACTIVE_FIXTURE_ORACLE: the same-session import with an active root');
  assert.equal(result.sameCounts.retainedHits,1,'HISTORY_PROOF_ACTIVE_FIXTURE_ORACLE: the prior\'s checkpoint, the same root, is re-bound to its proofs');
  assert.ok(result.sameCounts.restoredRootIds.includes(activeRoot.id),'HISTORY_PROOF_ACTIVE_HIT_ORACLE: the active root is restored under its proof');
  emit('HISTORY-PROOF-ACTIVE-ROOT',{activeRootRestored:true,restoredRoots:result.sameCounts.restoredRoots,identical:true});
 }
 const editedRoot=async edit=>{const copy=plain(rootBody);await edit(copy);return encodeBackup(b.worker().realm,copy);};
 // The active root is segmented (/2) with a multi-segment record array.
 const aseg=copy=>copy.recovery.entries.find(entry=>entry.id===activeRoot.id).projectParts.entries.find(part=>part.segments&&part.segments.length>1).segments[1];
 assert.ok(activeRoot.projectParts?.schema===SEGMENTED&&activeRoot.projectParts.entries.some(part=>part.segments&&part.segments.length>1),'HISTORY_PROOF_ACTIVE_FIXTURE_ORACLE: the active root has a multi-segment record array');
 const activeFaults={
  'active-snapshot-member':async copy=>{const {member,snapshot}=await snapshotMember(copy,activeRoot.id);snapshot.view={...snapshot.view,scrollY:998};const bytes=Buffer.from(await (await encodeBackup(b.worker().realm,snapshot)).arrayBuffer());const entry=copy.recovery.entries.find(row=>row.id===activeRoot.id);copy.recovery.compressedProjectBytes+=bytes.length-entry.byteSize;entry.sha256=await setMemberBytes(b.worker().realm,copy,member,bytes);entry.byteSize=bytes.length;},
  'active-part-member':async copy=>{const entry=copy.recovery.entries.find(row=>row.id===activeRoot.id),part=entry.projectParts.entries.find(row=>!row.segments),member=copy.artifacts.find(a=>a.archiveKind==='RECOVERY_BYTES'&&a.sha256===part.sha256),bytes=Buffer.concat([Buffer.from(member.base64,'base64'),Buffer.from(' ')]);const info=copy.recovery.files[part.sha256];delete copy.recovery.files[part.sha256];const sha256=await setMemberBytes(b.worker().realm,copy,member,bytes);member.filename=sha256+'.bin';member.artifactId='RECOVERY-BYTES-'+sha256;const row=copy.packageManifest.artifacts.find(a=>a.sha256===sha256);Object.assign(row,{artifactId:member.artifactId,filename:member.filename});copy.recovery.files[sha256]={...info,byteSize:bytes.length};copy.recovery.retainedFileBytes+=bytes.length-info.byteSize;part.sha256=sha256;part.byteSize=bytes.length;},
  'active-manifest-label':copy=>{copy.recovery.entries.find(entry=>entry.id===activeRoot.id).label='Edited backup label';},
  // A segment of the active root relabelled, and its segment count raised.
  'active-segment-member':async copy=>{const part=aseg(copy),member=copy.artifacts.find(a=>a.archiveKind==='RECOVERY_BYTES'&&a.sha256===part.sha256),bytes=Buffer.concat([Buffer.from(member.base64,'base64'),Buffer.from(' ')]);const info=copy.recovery.files[part.sha256];delete copy.recovery.files[part.sha256];const sha256=await setMemberBytes(b.worker().realm,copy,member,bytes);member.filename=sha256+'.bin';member.artifactId='RECOVERY-BYTES-'+sha256;const row=copy.packageManifest.artifacts.find(a=>a.sha256===sha256);Object.assign(row,{artifactId:member.artifactId,filename:member.filename});copy.recovery.files[sha256]={...info,byteSize:bytes.length};copy.recovery.retainedFileBytes+=bytes.length-info.byteSize;part.sha256=sha256;part.byteSize=bytes.length;},
  'active-segment-count':copy=>{aseg(copy).count++;}
 };
 assert.deepEqual(Object.keys(activeFaults),[...ACTIVE_FAULT_CASES]);
 for(const [label,edit] of Object.entries(activeFaults)){
  const result=await activeCompare(label,await editedRoot(edit));
  assert.equal(result.same.ok,false,'HISTORY_PROOF_ACTIVE_FIXTURE_ORACLE '+label+': the corrupted active version is refused');
  emit('HISTORY-PROOF-ACTIVE-FAULT-'+label,{refused:true,code:result.same.code});
 }
 for(const [label,realm] of Object.entries({'text-encoder':swaps.textEncoder,'hash-sha256-bytes':swaps.hashBytes,'json-parse':swaps.jsonParse,'decompression-stream':swaps.decompression,'blob-array-buffer':swaps.blobArrayBuffer,'engine-property':swaps.engineProperty,'schema-definition':swaps.schemaRefusesEarly})){
  const before=await activeCompare('active-before-'+label,rootBackup,{realm});
  assert.deepEqual(before.sameCounts.restoredRootIds,before.freshCounts.restoredRootIds,'HISTORY_PROOF_ACTIVE_INPUTS_ORACLE before-'+label+': a root was restored under a proof whose inputs changed');
  // A change made after proofs were used is redone cold before the import
  // commits: its outcome is a cold import's under the change made at the
  // same point, or (redone) from the start.
  const at=await activeCompare('active-rebound-'+label,rootBackup,{at:{id:activeRoot.id,change:realm},orCold:before.cold});
  assert.ok(!at.sameCounts.restoredRootIds.includes(activeRoot.id),'HISTORY_PROOF_ACTIVE_INPUTS_ORACLE rebound-'+label+': the active root was restored under its proof after a change of its inputs');
  assert.deepEqual(at.sameCounts.restoredRootIds,at.freshCounts.restoredRootIds,'HISTORY_PROOF_ACTIVE_INPUTS_ORACLE rebound-'+label+': a root restored after a change of its inputs used its proof');
  emit('HISTORY-PROOF-ACTIVE-REALM-'+label,{beforeRefused:!before.same.ok,beforeCode:before.same.code??null,reboundRefused:!at.same.ok,reboundCode:at.same.code??null,restoredAsFresh:true});
 }
}
// 17. The IMMUTABLE_HISTORY_CONFLICT check under Tier 1.5 (restoredContext).
async function restoredConflictsSection(context){
 const {source,emit}=context;
 const {b,jobId,retired,backup,body,recovery,ids,rootCount,ledgerOf,holding,refuseMarked,titleOf,marked,compare,happy,restoredIds,nonActiveRoots}=await restoredContext(context);
 // The IMMUTABLE_HISTORY_CONFLICT check is cold: a change of the parts
 // list's canonical text made at the first restored root with parts (after
 // its proof checks digested that list) is seen by it, left in place or
 // undone at the next entry; the digest those checks hold stands in only
 // under natives confirmed in the conflict check's own turn.
 const partsRoot=recovery.entries.find(entry=>restoredIds.includes(entry.id)&&entry.projectParts),nextEntryId=recovery.entries[recovery.entries.indexOf(partsRoot)+1]?.id;
 assert.ok(partsRoot&&nextEntryId,'HISTORY_PROOF_TIER15_FIXTURE_ORACLE: a restored root with parts and a later entry');
 const conflicts={'parts-text-encoder':{id:partsRoot.id,change:swaps.textEncoderParts},'parts-text-encoder-transient':{id:partsRoot.id,change:swaps.textEncoderParts,until:{point:'history-entry',id:nextEntryId}}};
 assert.deepEqual(Object.keys(conflicts),[...CONFLICT_CASES]);
 for(const [label,at] of Object.entries(conflicts)){
  const result=await compare('conflict-'+label,backup,{at});
  assert.equal(result.cold.code,'IMMUTABLE_HISTORY_CONFLICT','HISTORY_PROOF_TIER15_FIXTURE_ORACLE conflict-'+label+': the cold conflict check refuses the changed parts digest');
  emit('HISTORY-PROOF-TIER15-CONFLICT-'+label,{refused:!result.same.ok,code:result.same.code??null,restoredAsFresh:true});
 }
}
// A digest-scope native changed by a getter the Tier 1.5 validator walk runs,
// left changed into the digest pass: rootValidatorsUnchanged checks the baseline
// before its walk, and the walk reads @@toStringTag on each node. The getter is
// recorded in the captured validator graph, so it runs on every walk, after the
// baseline check; only the after-walk reconfirmation sees the change it leaves.
const walkFrames=()=>String(new Error().stack).split('\n').slice(2).map(line=>line.trim().replace(/^at /,'').replace(/ \(.*\/([^/]+\.(?:m?js)):(\d+):\d+\)$/,' ($1:$2)'));
const inProvenInputsWalk=stack=>{const i=stack.findIndex(f=>f.startsWith('rootValidatorsUnchanged'));return i>=0&&(stack[i+1]?.startsWith('bindCheckpointBody')||stack[i+1]?.startsWith('readCheckpointBody'));};
function installDateTagGetter(t){Object.defineProperty(t.Date.prototype,Symbol.toStringTag,{configurable:true,enumerable:false,get(){const plan=t.__attackPlan;if(this===t.Date.prototype&&plan&&!plan.armed&&plan.when(walkFrames())){plan.armed=true;plan.undo=plan.change(t);}return undefined;}});}
const WALK_TITLE='Exact retained walk title ';
async function tier15WalkInputCase(context){
 const {source,emit}=context;
 // A: JSON.parse returns the title 1 part's string as title 8 once (restore).
 // B: TextEncoder maps title 8 back to title 1 once (the digest pass), armed by
 // the getter inside the provenInputs walk after its baseline check.
 const jsonOnce=log=>t=>{const original=t.JSON.parse;t.JSON.parse=function(text,reviver){const value=original.call(this,text,reviver);if(typeof value==='string'&&value.startsWith(WALK_TITLE+'1 ')){t.JSON.parse=original;log.push('A');return WALK_TITLE+'8 '+value.slice((WALK_TITLE+'1 ').length);}return value;};return ()=>{t.JSON.parse=original;};};
 const encoderOnce=log=>t=>{const proto=t.TextEncoder.prototype,original=proto.encode;proto.encode=function(text){if(typeof text==='string'&&text.includes(WALK_TITLE+'8 ')){proto.encode=original;log.push('B');return original.call(this,text.replace(WALK_TITLE+'8 ',WALK_TITLE+'1 '));}return original.call(this,text);};return ()=>{proto.encode=original;};};
 const b=browser(source,null,{onWorker:realm=>installDateTagGetter(realm.runtime)}),{store,page}=b;
 let p=await store.createProject({commandId:'HISTORY-PROOF-REUSE-WALK'});const jobId=p.job.JOB_ID;
 for(const n of [1,2]){const next=store.clone(p);next.job.JOB_TITLE=WALK_TITLE+n+' '+'retained title text '.repeat(300);p=await store.writeProject(next,{expectedProjectRevision:p.revision});await store.saveCheckpoint(jobId,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,view:page.copy({activeStage:1,activeView:'Workflow',drafts:{},scrollX:0,scrollY:n}),label:'Saved view'});}
 await store.exportPackage(jobId);
 const backup=await store.exportPackage(jobId),body=await backupBody(backup),ids=body.recovery.entries.map(entry=>entry.id);
 const titleOf=async entry=>{const member=body.artifacts.find(a=>a.archiveKind==='RECOVERY_SNAPSHOT'&&a.checkpointId===entry.id),snapshot=JSON.parse(gunzipSync(Buffer.from(member.base64,'base64')).toString('utf8')),part=snapshot.projectParts?.entries.find(row=>JSON.stringify(row.path)==='["job","JOB_TITLE"]'),file=part&&body.artifacts.find(a=>a.archiveKind==='RECOVERY_BYTES'&&a.sha256===part.sha256);return file?JSON.parse(Buffer.from(file.base64,'base64').toString('utf8')):snapshot.project?.job?.JOB_TITLE;};
 let target=null;for(const entry of body.recovery.entries.filter(row=>!row.projectReference&&row.id!==body.recovery.activeId))if(String(await titleOf(entry)||'').startsWith(WALK_TITLE+'1 '))target=entry;
 assert.ok(target,'HISTORY_PROOF_TIER15_WALK_FIXTURE_ORACLE: the archived root titled 1 with a retained title part');
 const held={rows:copyRows(b.rows,page),ledger:ownLedger(b.worker().realm.runtime).save()};
 const arm=t=>{const log=[];let undoA=null;t.__onImportReuse=(where,id)=>{if(!undoA&&where==='restore-rebound'&&id===target.id){undoA=jsonOnce(log)(t);t.__attackPlan={armed:false,when:stack=>log.includes('A')&&inProvenInputsWalk(stack),change:encoderOnce(log)};}};return {log,undo(){undoA?.();t.__attackPlan?.undo?.();delete t.__attackPlan;delete t.__onImportReuse;}};};
 // HEAD: the proof-holding worker (pairs dropped, so the target is Tier 1.5).
 for(const [name,data] of held.rows)b.rows.set(name,new Map([...data].map(([key,value])=>[key,page.copy(value)])));
 const t=b.worker().realm.runtime;ownLedger(t).restore(held.ledger);ownLedger(t).dropPairs();
 const armedHead=arm(t);let same;try{same=await importOutcome(b,backup,jobId,ids);}finally{armedHead.undo();}
 // Cold page-realm store: no proofs, no walk, so B never fires.
 const cold=coldCopy(held.rows,source);installDateTagGetter(cold.runtime);const armedCold=arm(cold.runtime);let coldOut;try{coldOut=asWorkerFrame(await importOutcome({rows:cold.rows,store:cold.store,page:cold},backup,jobId,ids));}finally{armedCold.undo();}
 assert.deepEqual(same,coldOut,'HISTORY_PROOF_TIER15_EQUIVALENCE_ORACLE digest-input-walk: a change the proven root\'s validator walk left standing skipped the static check that a cold store runs');
 assert.equal(same.ok,false,'HISTORY_PROOF_TIER15_WALK_FIXTURE_ORACLE digest-input-walk: the altered value is refused');
 assert.ok(armedHead.log.includes('A')&&armedHead.log.includes('B'),'HISTORY_PROOF_TIER15_WALK_FIXTURE_ORACLE digest-input-walk: both changes fired in the proof-holding worker');
 emit('HISTORY-PROOF-TIER15-UNBOUND-digest-input-walk',{refused:!same.ok,code:same.code??null,walkChangeFired:true});
}
// 18. Restored values bound only by their own digests (restoredContext).
async function restoredUnboundSection(context){
 const {source,emit}=context;
 const {b,jobId,retired,backup,body,recovery,ids,rootCount,ledgerOf,holding,refuseMarked,titleOf,marked,compare,happy,restoredIds,nonActiveRoots}=await restoredContext(context);
 // Values bound only by natives seen unchanged around their awaited restore
 // (UNBOUND_CASES): each change is made after provenImportRoot bound the
 // proof and undoes itself within the restore, so natives are unchanged
 // again when the restore returns. Only a digest pass of the restored value,
 // run under natives confirmed before it, binds it: every import refuses or
 // accepts as the cold page-realm store, nothing is minted from the changed
 // value, and each change was made exactly once in each runtime.
 const counted=make=>{const counters=[];return {counters,change:runtime=>{const counter={count:0};counters.push(counter);return make(counter)(runtime);}};};
 const unbound=async(label,options,counters,code)=>{
  const result=await importThreeWays(options.b,source,options);
  assertImportsAsCold('unbound-'+label,result);
  assert.equal(result.cold.code,code,'HISTORY_PROOF_TIER15_FIXTURE_ORACLE unbound-'+label+': the cold outcome');
  for(const list of counters)assert.deepEqual(list.map(counter=>counter.count),[1,1,1],'HISTORY_PROOF_TIER15_FIXTURE_ORACLE unbound-'+label+': each runtime made the change once');
  emit('HISTORY-PROOF-TIER15-UNBOUND-'+label,{refused:!result.same.ok,code:result.same.code??null,changes:counters.length});
  return result;
 };
 // A root's retained title changed within its restore, and the canonical
 // text of that title changed back within the digest pass: natives seen only
 // after the pass would take the changed value for the proven one.
 const TITLE_1='Exact retained History title 1 ';let titled=null;
 for(const entry of recovery.entries.filter(row=>!row.projectReference&&row.id!==recovery.activeId))if(String(await titleOf(entry)||'').startsWith(TITLE_1))titled=entry;
 assert.ok(titled&&restoredIds.includes(titled.id),'HISTORY_PROOF_TIER15_FIXTURE_ORACLE: the root titled 1 is restored under its proof');
 const nb=browser(source),note=await noteFixture(nb);
 assert.equal((await exportOutcome(nb.store,note.jobId)).ok,true,'HISTORY_PROOF_TIER15_FIXTURE_ORACLE: the minting export of the note fixture');
 const noteBackup=await nb.store.exportPackage(note.jobId),noteRecovery=(await backupBody(noteBackup)).recovery,noteIds=noteRecovery.entries.map(entry=>entry.id);
 const noteHeld={rows:copyRows(nb.rows,nb.page),ledger:ownLedger(nb.worker().realm.runtime).save()};
 const noteRoot=noteRecovery.entries.find(entry=>!entry.projectReference&&entry.id!==noteRecovery.activeId&&hasNotePart(entry));
 assert.ok(noteRoot,'HISTORY_PROOF_TIER15_FIXTURE_ORACLE: an archived root whose vendor note is a retained part');
 const NOTE_1=VENDOR_NOTE+'1 ',refuseNote1=runtime=>{runtime.__recoveryRefusal=project=>String(project?.vendorExtension?.note||'').startsWith(NOTE_1);return ()=>{delete runtime.__recoveryRefusal;};};
 const dropPairs=ledger=>ledger.dropPairs();
 {
  const parse=counted(counter=>onceSwaps.jsonParse(NOTE_1,'EXACT vendor note 1 ',counter));
  await unbound('archived',{b:nb,held:noteHeld,blob:noteBackup,jobId:note.jobId,entryIds:noteIds,ledger:dropPairs,at:{id:noteRoot.id,change:parse.change}},[parse.counters],'HISTORY_VERSION_MISMATCH');
 }
 {
  // The derived check refuses the root with note 1: a pair check run on the
  // changed note must never mint its pair, and the next import, unchanged,
  // refuses that root as cold.
  const parse=counted(counter=>onceSwaps.jsonParse(NOTE_1,'EXACT vendor note 1 ',counter));
  const first=await unbound('mint',{b:nb,held:noteHeld,blob:noteBackup,jobId:note.jobId,entryIds:noteIds,ledger:dropPairs,realm:refuseNote1,at:{id:noteRoot.id,change:parse.change}},[parse.counters],'HISTORY_VERSION_MISMATCH');
  assert.ok(!first.samePairs.some(key=>key.startsWith(noteRoot.projectSha256+':')),'HISTORY_PROOF_TIER15_MINT_ORACLE unbound-mint: a pair was minted from a changed restored value');
  const after={rows:copyRows(nb.rows,nb.page),ledger:ownLedger(first.worker).save()};
  const second=await importThreeWays(nb,source,{held:after,blob:noteBackup,jobId:note.jobId,entryIds:noteIds,realm:refuseNote1});
  assertImportsAsCold('unbound-mint-unchanged',second);
  assert.equal(second.cold.code,'HISTORY_VERSION_INCOMPATIBLE','HISTORY_PROOF_TIER15_FIXTURE_ORACLE unbound-mint-unchanged: the cold refusal of the root with note 1');
  emit('HISTORY-PROOF-TIER15-UNBOUND-mint-unchanged',{refused:!second.same.ok,code:second.same.code??null,changes:0});
 }
 {
  // The active version (P2) is a root holding the note part; its pair and
  // proofs come from a same-session import.
  for(const [name,data] of noteHeld.rows)nb.rows.set(name,new Map([...data].map(([key,value])=>[key,nb.page.copy(value)])));ownLedger(nb.worker().realm.runtime).restore(noteHeld.ledger);
  await note.write(3);
  assert.equal((await exportOutcome(nb.store,note.jobId)).ok,true,'HISTORY_PROOF_TIER15_FIXTURE_ORACLE: the export after a later write');
  const rootBackup=await nb.store.exportPackage(note.jobId),rootRecovery=(await backupBody(rootBackup)).recovery,activeRoot=rootRecovery.entries.find(entry=>entry.id===rootRecovery.activeId);
  assert.ok(!activeRoot.projectReference&&hasNotePart(activeRoot),'HISTORY_PROOF_TIER15_FIXTURE_ORACLE: the active version is a root with the note part');
  await nb.store.importPackage(rootBackup);
  const rootHeld={rows:copyRows(nb.rows,nb.page),ledger:ownLedger(nb.worker().realm.runtime).save()};
  const parse=counted(counter=>onceSwaps.jsonParse(VENDOR_NOTE+'3 ','EXACT vendor note 3 ',counter));
  await unbound('active',{b:nb,held:rootHeld,blob:rootBackup,jobId:note.jobId,entryIds:rootRecovery.entries.map(entry=>entry.id),at:{id:activeRoot.id,change:parse.change}},[parse.counters],'HISTORY_VERSION_MISMATCH');
 }
 {
  const parse=counted(counter=>onceSwaps.jsonParse(TITLE_1,'Exact retained History title 8 ',counter)),encode=counted(counter=>onceSwaps.textEncoder('History title 8 ','History title 1 ',counter));
  const both=runtime=>{const undoParse=parse.change(runtime),undoEncode=encode.change(runtime);return ()=>{undoEncode();undoParse();};};
  await unbound('digest-input',{b,held:holding,blob:backup,jobId,entryIds:ids,ledger:dropPairs,at:{id:titled.id,change:both}},[parse.counters,encode.counters],'PROJECT_INTEGRITY_FAILED');
 }
 // The same digest-input pattern with the second change moved into the proven
 // root's validator walk, caught only by rootValidatorsUnchanged's after-walk
 // reconfirmation.
 await tier15WalkInputCase(context);
}

// 19. The input checks a proof use re-runs (the validator graph, the decode
// natives, the byte and the digest primitives) compare each current property
// descriptor with its capture, whose field names they read once. In a
// storage-worker realm each check refuses every change of a captured
// descriptor (its value, writable, enumerable, a data property made an
// accessor, the same made an accessor whose captured value and writable the
// realm's Object.prototype supplies, an extra field), an added own key, a
// changed prototype and a changed Map entry of the validator graph, and
// accepts the state again once the change is undone.
export const INPUT_CHECKS=Object.freeze(['validators','natives','byte-primitives','digest-primitives']);
const INPUT_CHECK_NATIVES=Object.freeze({'natives':['JSON.parse','TextDecoder.prototype.decode','DecompressionStream.prototype.readable','Response.prototype.arrayBuffer','Blob.prototype.arrayBuffer','ReadableStream.prototype.getReader','Uint16Array.prototype.set','Promise.prototype.then'],'byte-primitives':['Blob.prototype.arrayBuffer','Blob.prototype.slice','Uint8Array.prototype.set','Uint32Array.prototype.subarray','ArrayBuffer.prototype.slice','DataView.prototype.getUint32','TextEncoder.prototype.encode'],'digest-primitives':['TextEncoder.prototype.encode','TextEncoder.prototype.encodeInto']});
async function inputChecksSection(context){
 const {source,emit}=context;
 const r=projectStoreRuntime({sourceOverrides:{'project-store.js':source},environment:workerEnvironment('HISTORY-PROOF-INPUT-CHECKS')}),realm=r.runtime,I=realm.__historyProofLedger.internals();
 const blob=new realm.Blob(['input checks']);
 const checks={
  'validators':()=>{const captured=I.captureRootValidators(I.initialRootDigestPrimitives);assert.ok(captured,'HISTORY_PROOF_INPUT_CHECK_FIXTURE_ORACLE validators: captured');return ()=>I.rootValidatorsUnchanged(captured);},
  'natives':()=>{const captured=I.captureHistoryProofNatives();assert.ok(captured,'HISTORY_PROOF_INPUT_CHECK_FIXTURE_ORACLE natives: captured');return ()=>I.historyProofNativesUnchanged(captured);},
  'byte-primitives':()=>{const captured=I.checkpointBytePrimitives(blob);assert.ok(captured,'HISTORY_PROOF_INPUT_CHECK_FIXTURE_ORACLE byte primitives: captured');return ()=>I.checkpointBytePrimitivesMatch(captured);},
  'digest-primitives':()=>{const captured=I.captureRootDigestPrimitives();assert.ok(captured,'HISTORY_PROOF_INPUT_CHECK_FIXTURE_ORACLE digest primitives: captured');return ()=>I.rootDigestPrimitivesUnchanged(captured);}};
 const describe=realm.Object.getOwnPropertyDescriptor;
 // Each change returns its undo; the extra field is reported only by the
 // realm's descriptor reader, for that one property. The shadowed accessor's
 // descriptor literals are the host's, whose prototype the change leaves.
 const changes={
  'value':(target,key,d)=>{realm.Object.defineProperty(target,key,Object.hasOwn(d,'value')?{...d,value:realm.Function('return function changed(){}')()}:{...d,get:realm.Function('return function changed(){}')()});return ()=>realm.Object.defineProperty(target,key,d);},
  'writable':(target,key,d)=>{if(!Object.hasOwn(d,'value'))return null;realm.Object.defineProperty(target,key,{...d,writable:!d.writable});return ()=>realm.Object.defineProperty(target,key,d);},
  'enumerable':(target,key,d)=>{realm.Object.defineProperty(target,key,{...d,enumerable:!d.enumerable});return ()=>realm.Object.defineProperty(target,key,d);},
  'accessor':(target,key,d)=>{if(!Object.hasOwn(d,'value'))return null;const value=d.value;realm.Object.defineProperty(target,key,{get:()=>value,enumerable:d.enumerable,configurable:true});return ()=>realm.Object.defineProperty(target,key,d);},
  'shadowed-accessor':(target,key,d)=>{
   if(!Object.hasOwn(d,'value'))return null;const shadow=realm.Object.prototype,changed=realm.Function('return function changed(){}')();
   Object.defineProperty(target,key,{get:()=>changed,set:undefined,enumerable:d.enumerable,configurable:true});
   Object.defineProperty(shadow,'value',{value:d.value,writable:true,enumerable:false,configurable:true});Object.defineProperty(shadow,'writable',{value:d.writable,writable:true,enumerable:false,configurable:true});
   return ()=>{delete shadow.value;delete shadow.writable;Object.defineProperty(target,key,{value:d.value,writable:d.writable,enumerable:d.enumerable,configurable:d.configurable});};},
  'extra-field':(target,key)=>{realm.Object.getOwnPropertyDescriptor=function(object,name){const found=Reflect.apply(describe,this,[object,name]);return object===target&&name===key&&found?{...found,extra:true}:found;};return ()=>{realm.Object.getOwnPropertyDescriptor=describe;};},
  'added':target=>{if(!realm.Object.isExtensible(target))return null;realm.Object.defineProperty(target,'__inputCheckAdded',{value:1,writable:true,enumerable:true,configurable:true});return ()=>{delete target.__inputCheckAdded;};}};
 const results=Object.fromEntries(INPUT_CHECKS.map(name=>[name,{changes:0,refused:0,acceptedAfterUndo:0}]));
 const apply=(name,label,target,key,kind)=>{
  const check=checks[name](),d=describe(target,key);
  assert.equal(check(),true,'HISTORY_PROOF_INPUT_CHECK_FIXTURE_ORACLE '+name+' '+label+': unchanged state refused');
  if(!d||!d.configurable&&kind!=='added'&&kind!=='extra-field')return;
  const undo=changes[kind](target,key,d);if(!undo)return;
  let during;try{during=check();}finally{undo();}
  const after=check();results[name].changes++;
  assert.equal(during,false,'HISTORY_PROOF_INPUT_CHECK_ORACLE '+name+' '+label+' '+kind+': a changed captured input was accepted');
  assert.equal(after,true,'HISTORY_PROOF_INPUT_CHECK_ORACLE '+name+' '+label+' '+kind+': the restored state was refused');
  results[name].refused++;results[name].acceptedAfterUndo++;
 };
 const resolve=path=>{const parts=path.split('.'),key=parts.pop();let target=realm;for(const part of parts)target=target[part];return [target,key];};
 for(const [name,paths] of Object.entries(INPUT_CHECK_NATIVES))for(const path of paths){const [target,key]=resolve(path);for(const kind of Object.keys(changes))apply(name,path,target,key,kind);}
 // The validator graph: nodes spread over the walk, each with a
 // configurable property, a changed prototype and a changed Map entry.
 const graph=I.captureRootValidators(I.initialRootDigestPrimitives).graph,open=graph.filter(row=>row.node&&!row.deep&&!row.frozen&&row.descriptors.some(([key,d])=>typeof key==='string'&&d.configurable));
 assert.ok(open.length>=3,'HISTORY_PROOF_INPUT_CHECK_FIXTURE_ORACLE validators: open graph nodes');
 for(const row of [open[0],open[Math.floor(open.length/2)],open.at(-1)]){
  const [key]=row.descriptors.find(([name,d])=>typeof name==='string'&&d.configurable);
  for(const kind of Object.keys(changes))apply('validators','node',row.node,key,kind);
 }
 {const check=checks.validators(),node=open.find(row=>realm.Object.isExtensible(row.node)).node,prototype=realm.Object.getPrototypeOf(node);realm.Object.setPrototypeOf(node,realm.Object.create(prototype));const during=check();realm.Object.setPrototypeOf(node,prototype);results.validators.changes++;assert.equal(during,false,'HISTORY_PROOF_INPUT_CHECK_ORACLE validators prototype: a changed prototype was accepted');assert.equal(check(),true,'HISTORY_PROOF_INPUT_CHECK_ORACLE validators prototype: the restored state was refused');results.validators.refused++;results.validators.acceptedAfterUndo++;}
 {const map=graph.find(row=>row.entries&&!row.frozen&&row.node instanceof realm.Map)?.node;assert.ok(map,'HISTORY_PROOF_INPUT_CHECK_FIXTURE_ORACLE validators: a Map in the graph');const check=checks.validators();map.set('__inputCheckEntry',1);const during=check();map.delete('__inputCheckEntry');results.validators.changes++;assert.equal(during,false,'HISTORY_PROOF_INPUT_CHECK_ORACLE validators map: a changed Map entry was accepted');assert.equal(check(),true,'HISTORY_PROOF_INPUT_CHECK_ORACLE validators map: the restored state was refused');results.validators.refused++;results.validators.acceptedAfterUndo++;}
 for(const name of INPUT_CHECKS)emit('HISTORY-PROOF-INPUT-CHECKS-'+name,results[name]);
}

// 20. In-session History pairs under the observed custody (observed-custody).
// A write derives its projection receipt under the application's observation
// of the value, so a superseded file a version still holds is recorded
// UNKNOWN and the overlay of every byte-verified artifact contradicts the
// receipt. In ONE proof-holding worker the normal flow (first-used write
// roots, operational roots with and without a returned file, a root a write's
// 'Previous project' append decodes and that reference, no-op saves on a write
// certificate, on a Saved view and on an own-row reference, and a Saved view
// sharing its rows with the 'Previous project' reference a view save made)
// leaves a STRICT pair for every version before its export, so the
// same-session import serves every version but the active one at Tier 2 and
// equals a fresh page and worker's import. The restricted custody decides
// only the pair, and only after the overlay check of the same value returned
// without refusing: a refusal only that overlay raises refuses a write's
// 'Previous project' read and a no-op save exactly as a cold single-realm
// runtime, and refuses the same-session import of a first-used root and of a
// 'Previous project' reference (whose own checks decide no read) exactly as a
// fresh cold import; a refusal only the restricted custody raises refuses no
// read (a write's 'Previous project' read and a no-op on an own-row
// reference accept exactly as a cold runtime) and mints no strict pair.
// Changed validators make no History selection (a first use's pair is minted
// only under the certificate's validators, captured before its decode; a
// 'Previous project' pair's validators replaced after their capture), a
// selection error mints nothing and refuses nothing, and no import path
// derives a pair under that custody. The one in-session path an import takes
// is its own leading first use of a local version no checkpoint consumed (a
// write after the export): its overlay check runs inside the import, its carry
// under the restricted custody serves only that import's preparation of its
// prior, and the import equals a fresh import (refuses as it, under an
// overlay-only refusal). An overlay-only refusal here is a property of the
// value in every worker from the project's creation: Tier 2 never re-derives
// at an import, so a refusal first raised there is seen by no strict pair
// (17fc4abb's included), and a root the commit path or a reproduced write
// derivation made strict without an overlay check is served at Tier 2 under
// such a refusal at 17fc4abb and here alike. These cases cover the pairs this
// section adds: first use, the 'Previous project' append and reference, and
// no-op saves.
const OBSERVED_FILE='production-instruction.txt';
const observedRecords=n=>({records:Array.from({length:800+60*n},(_,i)=>({id:'HISTORY-PROOF-OBSERVED-RECORD-'+i,text:'Exact retained record '+i+' '+'.'.repeat(i%41)}))});
const observedView=(r,n)=>r.copy({activeStage:1,activeView:'Workflow',drafts:{'#exact':{value:'Exact draft '+n}},scrollX:0,scrollY:n});
// The worker's checks per action of observedCustodyFixture, pinned:
// [action, derived checks (derivedProjectIntegrityIssues), recovery-
// compatibility checks (assertRecoveryCompatibility), restricted derivations
// (observedPairDerivation, each also one recovery-compatibility check)]. The
// in-session pair work is ADDED, worker-only work: a page or single-realm
// runtime holds no proofs and runs none of it, so these counts differ from a
// single-realm layout's for exactly these actions. Flagged for owner review:
// a first use whose write derivation the overlay does not reproduce runs one
// overlay check of the root ('write first-using ...': +1 compat; a consistent
// root's first use carries the write's derivation, +0); a write's 'Previous
// project' append of a contradicting root, after the overlay checks returned
// non-strict, one restricted derivation of the root and one of the reference
// (+2), a checkpoint's of the reference only ('save same view with changed
// files': +1); a no-op save on a write certificate carries the write's own
// derivation under the restricted custody (+0); a no-op save on a version
// without a pending write derivation ('save no-op on an own-row reference')
// one restricted derivation (+1). Each is one derived check of the version's
// project: about 4.3 s for the 61.5 MB Stage 30 project locally (about 3.5 s
// hosted), at most +3 per write, all within the unchanged 180 s action wait.
// The same-session import runs only its active version's checks and no
// restricted derivation of a pair (OBSERVED_IMPORT_CHECKS). Its new revision,
// derived under the overlay of the package's artifacts, contradicts the
// receipt the backup's version recorded under the observation (the superseded
// file), so the import derives that value once more under the observation
// that reproduces it (importObservedProjection): one more derived check of the
// project, +1 over the overlay path's two.
const OBSERVED_IMPORT_CHECKS=Object.freeze({derived:3,compat:1});
const OBSERVED_CUSTODY_COUNTS=Object.freeze([['create project',1,0,0],['write storing the Stage 1 file',3,2,0],['save no-op on a consistent write certificate',1,1,0],['save changed view',0,0,0],['write superseded without a checkpoint (consistent)',1,0,0],['write superseding the Stage 1 file',1,0,0],['save changed view',0,0,0],['save no-op on a Saved view',0,0,0],['write superseded without a checkpoint',1,0,0],['write first-using a contradicting root',2,1,0],['save no-op on a write certificate',1,1,0],['write after a no-op',1,0,0],['save changed view',0,0,0],['store a file outside a write',0,0,0],['write appending Previous project',5,4,2],['save changed view',0,0,0],['write',1,0,0],['save no-op on a write certificate',1,1,0],['operational write',1,0,0],['write first-using an operational root',2,1,0],['write reserving a Stage 1 prompt',2,1,0],['operational write capturing a response',6,5,2],['operational write with a returned file',6,5,2],['write first-using a returned-file root',2,1,0],['save changed view',0,0,0],['store a file outside a write',0,0,0],['save same view with changed files',2,2,1],['save no-op on an own-row reference',2,2,1],['save changed view sharing its rows',0,0,0],['write',1,0,0],['save changed view',0,0,0],['save no-op on a Saved view',0,0,0]]);
// One session's actions in the page realm of b, each with the worker's checks
// it ran. A write or save is the same action in any runtime r (the page of a
// browser pair, or a cold single-realm runtime over a copy of the rows).
async function observedWrite(r,p,{label,n,title=null,file=null,objective=false,view}){
 const next=r.store.clone(p);next.job.JOB_TITLE=title||'Exact observed History title '+n;next.vendorExtension=r.copy(observedRecords(n));
 const stored=file?await storeFile(r,next,{stage:1,filename:file,text:'Exact Stage 1 file '+file+'.\n',commandId:'HISTORY-PROOF-OBSERVED-'+file}):null;
 if(objective){next.job.EXACT_USER_OBJECTIVE_VERBATIM='Exact objective of input version '+n+'.';r.engine.recordHumanInputVersion(next,r.copy(['EXACT_USER_OBJECTIVE_VERBATIM']),'HUMAN_OPERATOR');}
 return {project:await r.store.writeProject(next,{expectedProjectRevision:p.revision,historyLabel:label,historyView:observedView(r,view)}),stored};
}
const observedSave=(r,p,view)=>r.store.saveCheckpoint(p.job.JOB_ID,{expectedProjectRevision:p.revision,expectedStateSha256:p.projectSha256,view:observedView(r,view),label:'Saved view'});
function observedSession(b){
 const {store,page}=b,actions=[];
 const now=()=>{const c=b.workers.length?b.counts():null;return c?[c.derived,c.compat,c.observedDerivations]:[0,0,0];};
 const s={p:null,n:0,actions,check:null,
  async step(name,action){const before=now(),value=await action(),after=now();actions.push([name,...after.map((count,index)=>count-before[index])]);return value;},
  create:commandId=>s.step('create project',async()=>{s.p=await store.createProject({commandId});}),
  write:(name,label,options)=>s.step(name,async()=>{const {project,stored}=await observedWrite(page,s.p,{label,n:++s.n,...options});s.p=project;s.check?.(project);return stored;}),
  save:(name,view)=>s.step(name,()=>observedSave(page,s.p,view)),
  outside:(name,filename)=>s.step(name,()=>storeFile(page,store.clone(s.p),{stage:1,filename,text:'{"exact":"'+filename+'"}\n',commandId:'HISTORY-PROOF-OBSERVED-'+filename})),
  operational:(name,view)=>s.step(name,async()=>{const next=store.clone(s.p);next.activeStage=Number(s.p.activeStage||1)+1;next.activeView='Records';s.p=await store.writeProject(next,{operational:true,expectedProjectRevision:s.p.revision,expectedStateSha256:s.p.projectSha256,historyLabel:'Response work saved',historyView:observedView(page,view)});s.check?.(s.p);})
 };
 return s;
}
const availabilityOf=(project,artifactId)=>project.projectData.applicationProjection.inputObservations.artifactCustody.find(row=>row.artifactId===artifactId)?.availability;
// A returned Stage 1 response file: a prompt reserved at the current input
// version, its response captured ('Response work saved') and its returned
// file bound to the issued slot by an operational write with pendingArtifacts
// ('Response work saved', the hosted kind of most first-used roots).
async function observedReturnedFile(b,s,view){
 const {store,page}=b,jobId=s.p.job.JOB_ID;let instructionId=null;
 await s.step('write reserving a Stage 1 prompt',async()=>{const next=store.clone(s.p);instructionId=page.prompts.reserveAndBuildPromptRecord(next,1,{operation:'COMPLETE'}).prompt.instructionId;s.p=await store.writeProject(next,{expectedProjectRevision:s.p.revision,expectedStateSha256:s.p.projectSha256,historyLabel:'Saved stage 1',historyView:observedView(page,view)});s.check?.(s.p);});
 const prompt=s.p.projectData.generatedPrompts.find(row=>row.instructionId===instructionId),m=page.prompts.promptFileManifest(prompt),slot=m.attachmentSlots.find(row=>row.role==='SUPPORTING_EVIDENCE');
 assert.ok(slot,'HISTORY_PROOF_OBSERVED_FIXTURE_ORACLE: the reserved prompt issues a returned-file slot');
 const intake=prompt.contextManifest.intakeCoverageManifest||{inputVersion:s.p.job.CURRENT_INPUT_VERSION,manifestSha256:'unused',units:[]};
 const capture={schema:'closed-loop-stage01-capture/2',inputVersion:intake.inputVersion,manifestSha256:intake.manifestSha256,pass1Completed:true,pass2OmissionChallenge:{completed:true,checkedCategories:['QUALIFIERS','EXCEPTIONS','DEPENDENCIES','NEGATIVE_REQUIREMENTS','DO_NOT_CHANGE','VISUAL_CONSTRAINTS','TEMPORAL_CONSTRAINTS','ACCEPTANCE_CONDITIONS','AUTHORITY_STATEMENTS','TOOL_RESTRICTIONS','FILE_REFERENCES','OUTPUT_FORMAT_REQUIREMENTS','CORRECTIONS','LATER_OVERRIDES'],omissionsFound:[],omissionsResolved:true},units:intake.units.map((unit,index)=>({sourceUnitId:unit.unitId,sourceRawValueSha256:unit.rawValueSha256,disposition:'EXTRACTED_RELEVANT_INFORMATION',reason:'',extractedStatements:[{statementKey:'statement-'+(index+1),text:unit.rawValueText||unit.label,statementClass:'FACT',sourceLocation:unit.sourceLocation}],...(unit.kind==='SUPPLIED_MATERIAL'?{externalInspectionClaimed:true}:{})}))};
 const schema=page.runtime.closedLoopWorkflowSchema,returned=new Blob(['Exact returned supporting evidence.'],{type:'text/plain'}),sha256=await page.runtime.closedLoopHash.sha256Bytes(returned);
 const envelope={schema:schema.RESPONSE_SCHEMA,contractProfileId:schema.CONTRACT_PROFILE_ID,jobId,stage:1,operation:'COMPLETE',promptIdentity:m.promptIdentity,packageId:m.packageId,operationReservationId:m.operationReservationId,challengeNonce:m.challengeNonce,scope:m.scope,responseType:'DATA_PROPOSAL',humanAuthorityCandidates:[],humanInputRequests:[],stageData:{EXACT_DELIVERABLE_REQUESTED:s.p.job.EXACT_USER_OBJECTIVE_VERBATIM,ASSUMPTIONS:'NONE',UNKNOWN_INFORMATION:'NONE',INPUT_SET_CONTENTS:JSON.stringify(capture)},records:{},evidence:[{temporaryKey:'returned-evidence',kind:'SYNTHETIC_CONTRACT_CONTROL',description:'Returned supporting evidence',location:'returned.txt',content:'Synthetic isolated History fixture; no real external actor.',authorityType:'AGENT_CLAIM',attachmentRef:{tempKey:'returned'}}],unresolved:[],warnings:[],attachments:[{temporaryKey:'returned',attachmentSlotId:slot.attachmentSlotId,role:slot.role,filename:'returned.txt',mediaType:'text/plain',byteSize:returned.size,sha256,required:true}]};
 const text=JSON.stringify(envelope);let rawResponseId=null;
 await s.step('operational write capturing a response',async()=>{
  const staged=await store.stageResponseFile({jobId,stage:1,blob:new Blob([text],{type:'application/json'}),rawFilename:'response.json',mediaType:'application/json',promptIdentity:m.promptIdentity,packageId:m.packageId,operationReservationId:m.operationReservationId,challengeNonce:m.challengeNonce}),{blob,storageKey,...descriptor}=staged;
  const captured=page.ingestion.captureRaw(s.p,{stage:1,text,promptRecord:prompt,transport:{...descriptor,authority:'AUTHORITATIVE_RESPONSE_FILE'}});rawResponseId=captured.rawRecord.rawResponseId;
  s.p=await store.writeProject(captured.project,{operational:true,expectedProjectRevision:s.p.revision,expectedStateSha256:s.p.projectSha256,historyView:observedView(page,view)});s.check?.(s.p);
 });
 await s.step('operational write with a returned file',async()=>{
  const next=page.engine.clone(s.p),lineage={rawResponseId,attachmentSlotId:slot.attachmentSlotId};
  const artifactId=page.engine.allocateId(next,'artifacts',page.copy({commandId:'HISTORY-PROOF-OBSERVED-RETURNED',targetSlot:slot.attachmentSlotId,parentId:rawResponseId,idempotencyKey:'FILE_INTAKE',payload:{stage:1,filename:'returned.txt',mediaType:'text/plain',byteSize:returned.size,sha256,lineage}}));
  const bound=page.ingestion.bindAttachmentSlots(next,page.copy({rawResponseId,files:[{artifactId,name:'returned.txt',type:'text/plain',size:returned.size,sha256,attachmentSlotId:slot.attachmentSlotId}]}));
  s.p=await store.writeProject(bound.project,{operational:true,expectedProjectRevision:s.p.revision,expectedStateSha256:s.p.projectSha256,historyView:observedView(page,view),pendingArtifacts:[{artifactId,jobId,blob:returned,filename:'returned.txt',mediaType:'text/plain',byteSize:returned.size,sha256,lineage:{stage:1,role:page.core.STAGES[0].role,logicalPath:'returned.txt',...lineage},createdAt:new Date().toISOString()}]});s.check?.(s.p);
  assert.ok((await store.listArtifacts(jobId)).some(row=>row.artifactId===artifactId),'HISTORY_PROOF_OBSERVED_FIXTURE_ORACLE: the returned file is stored with its write');
 });
}
// The fixture (one page and one worker throughout): the hosted journey's
// History in small, every class of in-session version, then the export.
async function observedCustodyFixture(b){
 const s=observedSession(b);
 await s.create('HISTORY-PROOF-OBSERVED');
 const instruction=await s.write('write storing the Stage 1 file','Saved stage 1',{file:OBSERVED_FILE,view:1});
 await s.save('save no-op on a consistent write certificate',1);
 await s.save('save changed view',2);
 await s.write('write superseded without a checkpoint (consistent)','Response work saved',{view:2});
 // A new input version supersedes the file: it is recorded UNKNOWN from here
 // on while every root still holds its bytes.
 s.check=project=>{assert.equal(availabilityOf(project,instruction.artifactId),'UNKNOWN','HISTORY_PROOF_OBSERVED_FIXTURE_ORACLE: every root from the supersede on records the superseded file UNKNOWN');assert.ok(project.projectData.artifacts.some(row=>b.page.engine.recordId(row,'artifacts')===instruction.artifactId),'HISTORY_PROOF_OBSERVED_FIXTURE_ORACLE: every root still holds the superseded file');};
 await s.write('write superseding the Stage 1 file','Saved stage 2',{objective:true,view:3});
 await s.save('save changed view',4);
 await s.save('save no-op on a Saved view',4);
 await s.write('write superseded without a checkpoint','Response work saved',{view:4});
 await s.write('write first-using a contradicting root','Saved stage 3',{view:5});
 // A no-op on the write's certificate, never followed by a changed-view
 // commit of that root.
 await s.save('save no-op on a write certificate',5);
 await s.write('write after a no-op','Saved stage 4',{view:7});
 await s.save('save changed view',8);
 // A file stored outside a write: the next write appends 'Previous project'.
 await s.outside('store a file outside a write','response.json');
 await s.write('write appending Previous project','Saved stage 5',{view:9});
 await s.save('save changed view',10);
 await s.write('write','Saved stage 6',{view:11});
 await s.save('save no-op on a write certificate',11);
 await s.operational('operational write',12);
 await s.write('write first-using an operational root','Response work saved',{view:12});
 await observedReturnedFile(b,s,12);
 await s.write('write first-using a returned-file root','Saved stage 7',{view:13});
 await s.save('save changed view',14);
 // A checkpoint with changed files and the same view leaves an own-row
 // 'Previous project' reference active; a no-op on it; then a changed-view
 // save: a Saved view sharing that reference's rows (and pair).
 await s.outside('store a file outside a write','selection.json');
 await s.save('save same view with changed files',14);
 await s.save('save no-op on an own-row reference',14);
 await s.save('save changed view sharing its rows',15);
 await s.write('write','Saved stage 30',{view:16});
 await s.save('save changed view',17);
 await s.save('save no-op on a Saved view',17);
 const jobId=s.p.job.JOB_ID,state=await b.store.metaGet('recovery:'+jobId),labels=state.entries.map(entry=>entry.label);
 assert.ok(labels.filter(label=>label==='Previous project').length>=4&&labels.filter(label=>label==='Response work saved').length>=5,'HISTORY_PROOF_OBSERVED_FIXTURE_ORACLE: Previous project references and response writes');
 return {s,jobId,state,instruction};
}
// Each History entry's pair key (its project digest, and the digest of the
// descriptor rows its snapshot stores), read from the stored snapshot.
async function observedPairKeys(b,jobId,state){
 const keys=new Map();
 for(const entry of state.entries){const body=JSON.parse(gunzipSync(Buffer.from(await snapshotRow(b.rows,jobId,entry.id).value.blob.arrayBuffer())).toString('utf8'));keys.set(entry.id,entry.projectSha256+':'+b.page.runtime.closedLoopHash.sha256Value(b.page.copy(body.artifacts)));}
 return keys;
}
const strictPairKeys=runtime=>new Set(ownLedger(runtime).pairList().filter(pair=>pair.derivedAt!==null).map(pair=>pair.projectSha256+':'+pair.descriptorsSha256));
// An import's outcome: the refusal, or the revision, the History (exported
// versions exactly, new ones by label) and the work, apart from activation
// fields and the projection's activation-time observation.
async function observedImportOutcome(b,jobId,exportedIds,run){
 try{
  const project=await run(),state=historyOf(b.rows,jobId),work=JSON.parse(activationWork(b,project)),projection=work.projectData?.applicationProjection;
  if(projection){delete projection.observedAt;if(projection.receipt){delete projection.receipt.canonicalInputSha256;delete projection.receipt.outputSha256;}}
  for(const stage of Object.values(work.stages||{}))if(stage?.gate)delete stage.gate.checkedAt;
  return plain({ok:true,revision:project.revision,work:JSON.stringify(work),activeId:exportedIds.includes(state.activeId)?state.activeId:'NEW-VERSION',history:state.entries.map(entry=>exportedIds.includes(entry.id)?JSON.stringify(entry):'NEW:'+entry.label)});
 }catch(error){return plain(failure(error));}
}
const observedOutcome=async promise=>{try{await promise;return {ok:true};}catch(error){return plain(failure(error));}};
const rowKeys=rows=>Object.fromEntries([...rows].map(([name,data])=>[name,[...data.keys()].sort()]));
// One action in the proof-holding worker of b, then the same action in a cold
// single-realm runtime (no worker, no proofs) over a copy of the rows it
// started from; arm installs a test hook in each runtime for its action.
async function observedAsCold(b,source,{project,arm=null,action,outcome}){
 const before=copyRows(b.rows,b.page),keys=rowKeys(b.rows),worker=b.worker().realm.runtime,undo=arm?.(worker);
 let same,value=null;try{same=await observedOutcome((async()=>{value=await action(b.page,project);})());}finally{undo?.();}
 const cold=coldCopy(before,source),coldUndo=arm?.(cold.runtime);let coldValue=null,other;
 try{other=asWorkerFrame(await observedOutcome((async()=>{coldValue=await action(cold,await cold.store.readProject(project.job.JOB_ID));})()));}finally{coldUndo?.();}
 if(same.ok&&outcome)Object.assign(same,plain(await outcome(b,value)));if(other.ok&&outcome)Object.assign(other,plain(await outcome(cold,coldValue)));
 return {same,other,value,keysUnchanged:isDeepStrictEqual(keys,rowKeys(b.rows))};
}
const historyLabelsOf=async(r,jobId)=>({labels:(await r.store.metaGet('recovery:'+jobId)).entries.map(entry=>entry.label)});
// The guards: an overlay-only refusal at a no-op and at a write's 'Previous
// project' read, a History selection error there, and validators changed at a
// first use, in one proof-holding session.
async function observedGuards(context){
 const {source}=context,b=browser(source),s=observedSession(b);
 await s.create('HISTORY-PROOF-OBSERVED-GUARDS');
 const instruction=await s.write('write storing the Stage 1 file','Saved stage 1',{file:OBSERVED_FILE,view:1});
 await s.save('save changed view',2);
 await s.write('write superseding the Stage 1 file','Saved stage 2',{objective:true,view:3});
 await s.save('save changed view',4);
 const jobId=s.p.job.JOB_ID,identity={jobId,artifactId:instruction.artifactId,filename:instruction.filename,byteSize:instruction.byteSize,sha256:instruction.sha256};
 const MARK='Exact observed refusal root',ledger=()=>ownLedger(b.worker().realm.runtime);
 // Raised only for MARK's value while the superseded file's custody is TRUE,
 // which only the overlay of every root artifact makes it.
 const refusal=runtime=>{runtime.__recoveryRefusal=project=>project?.job?.JOB_TITLE===MARK&&runtime.closedLoopProjectStore.artifactCustodyState(identity)==='TRUE';return ()=>{delete runtime.__recoveryRefusal;};};
 const unproven=projectSha256=>!ledger().roots().some(proof=>proof.kind==='root'&&proof.verifiedProjectSha256===projectSha256)&&!ledger().pairList().some(pair=>pair.projectSha256===projectSha256);
 await s.write('write','Saved stage 3',{title:MARK,view:5});const marked=s.p.projectSha256;
 // (b) The first no-op after that write: refused by the read's overlay check.
 const noop=await observedAsCold(b,source,{project:s.p,arm:refusal,action:(r,p)=>observedSave(r,p,5)});
 assert.equal(noop.same.ok,false,'HISTORY_PROOF_OBSERVED_REFUSAL_ORACLE: the no-op save is refused by the overlay check');
 assert.deepEqual(noop.same,noop.other,'HISTORY_PROOF_OBSERVED_REFUSAL_ORACLE: the no-op save refuses exactly as a cold single-realm runtime');
 // The read's byte checks bound the root's bytes before its refused derived
 // check, as before: it keeps that root proof, never a pair.
 assert.ok(noop.keysUnchanged&&!ledger().pairList().some(pair=>pair.projectSha256===marked),'HISTORY_PROOF_OBSERVED_REFUSAL_ORACLE: the refused no-op stores nothing and its root holds no pair');
 await s.save('save changed view',6);
 await s.outside('store a file outside a write','response.json');
 // (a) The write appending 'Previous project' for MARK's root.
 const writeAction=(r,p)=>observedWrite(r,p,{label:'Saved stage 4',n:s.n+1,view:7});
 const append=await observedAsCold(b,source,{project:s.p,arm:refusal,action:writeAction});
 assert.equal(append.same.ok,false,'HISTORY_PROOF_OBSERVED_REFUSAL_ORACLE: the Previous project read is refused by the overlay check');
 assert.deepEqual(append.same,append.other,'HISTORY_PROOF_OBSERVED_REFUSAL_ORACLE: the write refuses exactly as a cold single-realm runtime');
 assert.ok(append.keysUnchanged&&unproven(marked),'HISTORY_PROOF_OBSERVED_REFUSAL_ORACLE: the refused write stores nothing and the refused root holds no root proof or pair');
 const overlayRefusal={code:append.same.code,message:append.same.message,issues:append.same.issues,noopCode:noop.same.code,sameAsCold:true,keysUnchanged:true,refusedRootProven:false};
 // A History selection error for MARK's value at that same write, without the
 // refusal: the write succeeds as the cold runtime's does, nothing is strict.
 let fired=0;
 const selectionFault=runtime=>{runtime.__selectionFault=project=>project?.job?.JOB_TITLE===MARK&&++fired>0;return ()=>{delete runtime.__selectionFault;};};
 const selected=await observedAsCold(b,source,{project:s.p,arm:selectionFault,action:writeAction,outcome:async(r,value)=>({revision:value.project.revision,...await historyLabelsOf(r,jobId)})});
 assert.deepEqual(selected.same,selected.other,'HISTORY_PROOF_OBSERVED_REFUSAL_ORACLE: a History selection error changes no outcome of the write');
 assert.ok(selected.same.ok&&fired>0,'HISTORY_PROOF_OBSERVED_FIXTURE_ORACLE: the selection error fired at the write');
 assert.ok(!ledger().pairList().some(pair=>pair.projectSha256===marked&&pair.derivedAt!==null),'HISTORY_PROOF_OBSERVED_REFUSAL_ORACLE: a History selection error mints no strict pair');
 s.p=selected.value.project;s.n++;
 const selection={ok:true,sameAsCold:true,selectionErrors:fired,strict:false};
 await s.save('save changed view',8);
 // Validators changed after a write whose root no checkpoint consumed, left
 // in place over the next write: that first use makes no History selection
 // and mints no pair, so the import restores the root (Tier 1.5) as cold.
 await s.write('write superseded without a checkpoint','Response work saved',{title:'Exact observed validators root',view:8});
 const changedRoot=(await b.store.metaGet('recovery:'+jobId)).activeId,changedSha256=s.p.projectSha256;
 const selections=b.counts().historySelections,undo=swaps.engineProperty(b.worker().realm.runtime);
 try{await s.write('write under changed validators','Saved stage 5',{view:9});}finally{undo();}
 const guardSelections=b.counts().historySelections-selections,guardMinted=ledger().pairList().some(pair=>pair.projectSha256===changedSha256);
 assert.ok(guardSelections===0&&!guardMinted,'HISTORY_PROOF_OBSERVED_GUARD_ORACLE: a first use under changed validators makes no History selection and mints no pair');
 await s.save('save changed view',10);
 // Validators replaced while a write's 'Previous project' pair awaits its
 // source-binding check, after the pair captured them: its restricted
 // derivation makes no History selection under the replaced ones.
 await s.outside('store a file outside a write','selection.json');
 const worker=b.worker().realm.runtime;let pairUndo=null,swapSelections=null;
 worker.__afterPairSourceBindings=()=>{if(!pairUndo){pairUndo=swaps.engineProperty(worker);swapSelections=b.counts().historySelections;}};
 try{await s.write('write appending Previous project under changed validators','Saved stage 6',{view:11});}finally{delete worker.__afterPairSourceBindings;pairUndo?.();}
 const pairSelections=swapSelections===null?null:b.counts().historySelections-swapSelections;
 assert.ok(swapSelections!==null,'HISTORY_PROOF_OBSERVED_FIXTURE_ORACLE: the validators were replaced inside the Previous project pair\'s source-binding check');
 assert.equal(pairSelections,0,'HISTORY_PROOF_OBSERVED_GUARD_ORACLE: a Previous project pair whose validators changed after their capture makes no History selection');
 await s.save('save changed view',12);
 const backup=await b.store.exportPackage(jobId),exportedIds=(await backupBody(backup)).recovery.entries.map(entry=>entry.id),before=copyRows(b.rows,b.page);
 b.resetCounts();const same=await observedImportOutcome(b,jobId,exportedIds,()=>b.store.importPackage(backup)),sameCounts={...b.counts()};
 const fresh=browser(source,copyRows(before,b.page)),other=await observedImportOutcome(fresh,jobId,exportedIds,()=>fresh.store.importPackage(backup));
 assert.deepEqual(same,other,'HISTORY_PROOF_OBSERVED_GUARD_ORACLE: the import after changed validators equals a fresh import');
 assert.ok(same.ok&&sameCounts.restoredRootIds.includes(changedRoot)&&sameCounts.observedDerivations===0,'HISTORY_PROOF_OBSERVED_GUARD_ORACLE: the root first-used under changed validators is restored (Tier 1.5) and the import derives nothing under the observed custody');
 return {refusal:overlayRefusal,selection,validators:{selections:guardSelections,pairSelections,minted:false,restoredAtImport:true,observedDerivations:0,sameAsFresh:true}};
}
// An overlay-only refusal of one in-session version, a property of its value
// in every worker from the project's creation: a first-used root (first-use)
// or a 'Previous project' reference (previous-reference), whose own in-session
// checks decide no read. The same-session import refuses exactly as a fresh
// page and worker's import over a copy of the rows.
async function observedImportRefusal(context,kind){
 const {source}=context,marks={identity:null},MARK='Exact observed import refusal root',fires=[];
 const arm=(runtime,where)=>{runtime.__recoveryRefusal=project=>{const hit=project?.job?.JOB_TITLE===MARK&&Boolean(marks.identity)&&runtime.closedLoopProjectStore.artifactCustodyState(marks.identity)==='TRUE';if(hit)fires.push(where);return hit;};};
 const b=browser(source,null,{onWorker:realm=>arm(realm.runtime,'session')}),s=observedSession(b);
 await s.create('HISTORY-PROOF-OBSERVED-IMPORT-REFUSAL-'+kind);
 const instruction=await s.write('write storing the Stage 1 file','Saved stage 1',{file:OBSERVED_FILE,view:1}),jobId=s.p.job.JOB_ID;
 const identityOf=row=>({jobId,artifactId:row.artifactId,filename:row.filename,byteSize:row.byteSize,sha256:row.sha256});
 await s.save('save changed view',2);
 await s.write('write superseding the Stage 1 file','Saved stage 2',{objective:true,view:3});
 await s.save('save changed view',4);
 if(kind==='first-use'){
  marks.identity=identityOf(instruction);
  await s.write('write superseded without a checkpoint','Response work saved',{title:MARK,view:4});
  await s.write('write first-using it','Saved stage 3',{view:5});
 }else{
  await s.write('write','Saved stage 3',{title:MARK,view:5});await s.save('save changed view',6);
  marks.identity=identityOf(await s.outside('store a file outside a write','response.json'));
  await s.write('write appending Previous project','Saved stage 4',{view:7});
 }
 await s.save('save changed view',8);
 const inSession=fires.length;
 const backup=await b.store.exportPackage(jobId),exportedIds=(await backupBody(backup)).recovery.entries.map(entry=>entry.id),before=copyRows(b.rows,b.page);
 b.resetCounts();const same=await observedImportOutcome(b,jobId,exportedIds,()=>b.store.importPackage(backup));
 const fresh=browser(source,copyRows(before,b.page),{onWorker:realm=>arm(realm.runtime,'fresh')}),other=await observedImportOutcome(fresh,jobId,exportedIds,()=>fresh.store.importPackage(backup));
 assert.deepEqual(same,other,'HISTORY_PROOF_OBSERVED_IMPORT_REFUSAL_ORACLE '+kind+': the same-session import of a version only the overlay refuses must refuse exactly as a fresh cold import');
 assert.equal(same.ok,false,'HISTORY_PROOF_OBSERVED_IMPORT_REFUSAL_ORACLE '+kind+': the fresh import refuses');
 assert.ok(inSession>0,'HISTORY_PROOF_OBSERVED_IMPORT_REFUSAL_ORACLE '+kind+': the in-session overlay check of the value ran (and decided no read)');
 return {code:same.code,message:same.message,issues:same.issues,sameAsFresh:true,inSessionChecks:inSession,writesAccepted:true};
}
// A refusal only the observation-restricted custody raises (the superseded
// file UNKNOWN), armed for one action at a time in the worker and in a cold
// single-realm runtime over a copy of the rows: a write's 'Previous project'
// read of a root a checkpoint consumed (its append decode and its pair, each
// derived once more under that custody) and a no-op save on an own-row
// 'Previous project' reference (derived once more) accept exactly as the cold
// runtime, whose reads never derive under that custody. The restricted
// derivations raised it (OBSERVED_RESTRICTED_REFUSALS), and no strict pair of
// the refused value is minted.
const OBSERVED_RESTRICTED_REFUSALS=Object.freeze({write:2,noop:1});
async function observedRestrictedRefusal(context){
 const {source}=context,b=browser(source),s=observedSession(b);
 await s.create('HISTORY-PROOF-OBSERVED-RESTRICTED-REFUSAL');
 const instruction=await s.write('write storing the Stage 1 file','Saved stage 1',{file:OBSERVED_FILE,view:1});
 await s.save('save changed view',2);
 await s.write('write superseding the Stage 1 file','Saved stage 2',{objective:true,view:3});
 await s.save('save changed view',4);
 const jobId=s.p.job.JOB_ID,identity={jobId,artifactId:instruction.artifactId,filename:instruction.filename,byteSize:instruction.byteSize,sha256:instruction.sha256};
 const ROOT='Exact observed restricted refusal root',REFERENCE='Exact observed restricted refusal reference',worker=()=>b.worker().realm.runtime,fired={worker:0,cold:0};
 const refusal=title=>runtime=>{const where=runtime===worker()?'worker':'cold';runtime.__recoveryRefusal=project=>{const hit=project?.job?.JOB_TITLE===title&&runtime.closedLoopProjectStore.artifactCustodyState(identity)==='UNKNOWN';if(hit)fired[where]++;return hit;};return ()=>{delete runtime.__recoveryRefusal;};};
 // The descriptor digests of the value's strict pairs.
 const strictPairs=projectSha256=>ownLedger(worker()).pairList().filter(pair=>pair.projectSha256===projectSha256&&pair.derivedAt!==null).map(pair=>pair.descriptorsSha256);
 const compared=async(name,title,project,action,outcome=null)=>{
  const before={...fired},strict=strictPairs(project.projectSha256),result=await observedAsCold(b,source,{project,arm:refusal(title),action,outcome});
  assert.equal(result.same.ok,true,'HISTORY_PROOF_OBSERVED_RESTRICTED_REFUSAL_ORACLE '+name+': a refusal only the restricted custody raises must not refuse the read: '+JSON.stringify(result.same));
  assert.deepEqual(result.same,result.other,'HISTORY_PROOF_OBSERVED_RESTRICTED_REFUSAL_ORACLE '+name+': the read accepts exactly as a cold single-realm runtime');
  // The read's own overlay pair stands (NOT_STRICT, replacing a strict one the
  // commit made for the same rows): no strict pair of the value is added.
  assert.ok(strictPairs(project.projectSha256).every(key=>strict.includes(key)),'HISTORY_PROOF_OBSERVED_RESTRICTED_REFUSAL_ORACLE '+name+': a refusal under the restricted custody mints no strict pair');
  const restricted=fired.worker-before.worker;
  assert.ok(restricted>0&&fired.cold===0,'HISTORY_PROOF_OBSERVED_FIXTURE_ORACLE '+name+': the restricted derivations raised the refusal, which the cold runtime never derives');
  return {result,restricted};
 };
 await s.write('write','Saved stage 3',{title:ROOT,view:5});
 await s.save('save changed view',6);
 await s.outside('store a file outside a write','response.json');
 // (a) The write appending 'Previous project' for the root's value.
 const append=await compared('previous-project-write',ROOT,s.p,(r,p)=>observedWrite(r,p,{label:'Saved stage 4',n:s.n+1,title:REFERENCE,view:7}),async(r,value)=>({revision:value.project.revision,...await historyLabelsOf(r,jobId)}));
 s.p=append.result.value.project;s.n++;
 // (b) A no-op on the own-row 'Previous project' reference a same-view save
 // with changed files leaves active for the new root's value.
 await s.save('save changed view',8);
 await s.outside('store a file outside a write','selection.json');
 await s.save('save same view with changed files',8);
 const noop=await compared('own-row-noop',REFERENCE,s.p,(r,p)=>observedSave(r,p,8));
 assert.deepEqual({write:append.restricted,noop:noop.restricted},{...OBSERVED_RESTRICTED_REFUSALS},'HISTORY_PROOF_OBSERVED_FIXTURE_ORACLE: the restricted derivations of the write and of the no-op');
 return {writeSameAsCold:true,noopSameAsCold:true,writeRestricted:append.restricted,noopRestricted:noop.restricted,coldRestricted:fired.cold,strictMinted:false};
}
// The first use's strict branch (its overlay carry skipped by a test hook, so
// the overlay check runs for a root the overlay derives strictly): the pair is
// minted only under the certificate's validators, captured before the decode
// whose custody and source-binding checks it attests. Unchanged, a strict pair
// is minted; replaced right after that decode's source-binding check (the
// change a retained read re-validates for), none is.
async function observedFirstUseValidators(context){
 const {source}=context,minted={};let replaced=0;
 for(const kind of ['unchanged','replaced']){
  const b=browser(source),s=observedSession(b);
  await s.create('HISTORY-PROOF-OBSERVED-FIRST-USE-VALIDATORS-'+kind);
  await s.write('write storing the Stage 1 file','Saved stage 1',{file:OBSERVED_FILE,view:1});
  const root=s.p,worker=b.worker().realm.runtime;let undo=null;
  worker.__skipFirstUseCarry=true;
  if(kind==='replaced')worker.__afterSourceBindings=(project,deferred)=>{if(!undo&&deferred&&project?.job?.JOB_TITLE===root.job.JOB_TITLE){undo=swaps.engineProperty(worker);replaced++;}};
  try{await s.write('write first-using it','Saved stage 2',{view:2});}finally{delete worker.__skipFirstUseCarry;delete worker.__afterSourceBindings;undo?.();}
  minted[kind]=ownLedger(worker).pairList().filter(pair=>pair.projectSha256===root.projectSha256&&pair.derivedAt!==null).length;
 }
 assert.ok(minted.unchanged===1&&replaced===1,'HISTORY_PROOF_OBSERVED_FIXTURE_ORACLE: the first use\'s strict branch mints under unchanged validators, and the validators were replaced inside its decode');
 assert.equal(minted.replaced,0,'HISTORY_PROOF_OBSERVED_GUARD_ORACLE: a first use whose validators changed after its decode\'s custody and source-binding checks mints no pair');
 return {mintedUnchanged:true,mintedReplaced:false,replacedInDecode:true};
}
// A local write after the export, its root first used by importPackage
// itself (no checkpoint consumed it): the one in-session History path an
// import takes. The import's leading first use runs the overlay check of that
// root and, as it returns non-strict, carries the write's derivation under the
// restricted custody (one History selection, no restricted derivation); the
// import's preparation of its prior then re-binds that local version. The
// import equals a fresh page and worker's import. With an overlay-only
// refusal of the value armed in every worker from the project's creation,
// that check refuses inside the import and mints nothing, and the import
// refuses exactly as the fresh import (inSessionChecks: the session worker's
// refusals in its import beyond the fresh import's, the first use's own). As
// for OBSERVED_IMPORT_CHECKS, the import's observed derivation of its new
// revision adds one derived check.
const OBSERVED_IMPORT_FIRST_USE_CHECKS=Object.freeze({derived:4,compat:2});
async function observedImportFirstUse(context){
 const {source}=context,MARK='Exact observed import first-use root',rows={};
 for(const armed of [false,true]){
  const marks={identity:null},fires={session:0,fresh:0},label=armed?'refused':'accepted';
  const arm=(runtime,where)=>{if(armed)runtime.__recoveryRefusal=project=>{const hit=project?.job?.JOB_TITLE===MARK&&Boolean(marks.identity)&&runtime.closedLoopProjectStore.artifactCustodyState(marks.identity)==='TRUE';if(hit)fires[where]++;return hit;};};
  const b=browser(source,null,{onWorker:realm=>arm(realm.runtime,'session')}),s=observedSession(b);
  await s.create('HISTORY-PROOF-OBSERVED-IMPORT-FIRST-USE-'+label);
  const instruction=await s.write('write storing the Stage 1 file','Saved stage 1',{file:OBSERVED_FILE,view:1}),jobId=s.p.job.JOB_ID;
  await s.save('save changed view',2);
  await s.write('write superseding the Stage 1 file','Saved stage 2',{objective:true,view:3});
  await s.save('save changed view',4);
  const backup=await b.store.exportPackage(jobId),exportedIds=(await backupBody(backup)).recovery.entries.map(entry=>entry.id);
  marks.identity={jobId,artifactId:instruction.artifactId,filename:instruction.filename,byteSize:instruction.byteSize,sha256:instruction.sha256};
  await s.write('write after the export','Response work saved',{title:MARK,view:5});
  const inSession=fires.session,before=copyRows(b.rows,b.page);
  b.resetCounts();const same=await observedImportOutcome(b,jobId,exportedIds,()=>b.store.importPackage(backup)),counts={...b.counts()},sessionImport=fires.session-inSession;
  const fresh=browser(source,copyRows(before,b.page),{onWorker:realm=>arm(realm.runtime,'fresh')}),other=await observedImportOutcome(fresh,jobId,exportedIds,()=>fresh.store.importPackage(backup));
  assert.deepEqual(same,other,'HISTORY_PROOF_OBSERVED_IMPORT_REFUSAL_ORACLE import-first-use '+label+': the same-session import whose own first use takes the in-session path must equal a fresh import');
  if(!armed){
   assert.equal(same.ok,true,'HISTORY_PROOF_OBSERVED_TIER2_ORACLE import-first-use: the import succeeds');
   assert.ok(counts.historySelections===1&&counts.observedDerivations===0&&counts.retainedHits===1,'HISTORY_PROOF_OBSERVED_COUNT_ORACLE import-first-use: the import\'s first use selects once and derives nothing under the restricted custody, and its prior is re-bound ('+JSON.stringify({historySelections:counts.historySelections,observedDerivations:counts.observedDerivations,retainedHits:counts.retainedHits})+')');
   assert.deepEqual({derived:counts.derived,compat:counts.compat},{...OBSERVED_IMPORT_FIRST_USE_CHECKS},'HISTORY_PROOF_OBSERVED_COUNT_ORACLE import-first-use: the import\'s checks (its first use\'s overlay check added)');
   rows.accepted={ok:true,retainedHits:counts.retainedHits,historySelections:counts.historySelections,observedDerivations:counts.observedDerivations,derived:counts.derived,compat:counts.compat,identical:true};
  }else{
   assert.equal(same.ok,false,'HISTORY_PROOF_OBSERVED_IMPORT_REFUSAL_ORACLE import-first-use: the fresh import refuses');
   assert.ok(inSession===0&&sessionImport-fires.fresh===1,'HISTORY_PROOF_OBSERVED_IMPORT_REFUSAL_ORACLE import-first-use: the import\'s own first use ran the overlay check of the value and minted nothing ('+JSON.stringify({inSession,sessionImport,fresh:fires.fresh})+')');
   rows.refused={code:same.code,message:same.message,issues:same.issues,sameAsFresh:true,inSessionChecks:sessionImport-fires.fresh,writesAccepted:true};
  }
 }
 return rows;
}
async function observedCustodySection(context){
 const {source,emit}=context,rows=new Map();
 // The guards and the import refusals first: a read decided by the restricted
 // custody, or a pair made strict before the overlay check of its value
 // returned, is caught by them before the pairs and counts below.
 const guards=await observedGuards(context);
 rows.set('HISTORY-PROOF-OBSERVED-CUSTODY-OVERLAY-REFUSAL',guards.refusal);
 for(const kind of ['first-use','previous-reference'])rows.set('HISTORY-PROOF-OBSERVED-CUSTODY-IMPORT-REFUSAL-'+kind,await observedImportRefusal(context,kind));
 rows.set('HISTORY-PROOF-OBSERVED-CUSTODY-FIRST-USE-VALIDATORS',await observedFirstUseValidators(context));
 rows.set('HISTORY-PROOF-OBSERVED-CUSTODY-VALIDATORS-CHANGED',guards.validators);
 rows.set('HISTORY-PROOF-OBSERVED-CUSTODY-SELECTION-ERROR',guards.selection);
 const b=browser(source),{s,jobId,state,instruction}=await observedCustodyFixture(b);
 // Before the export every version's pair is strict: each root's, each
 // own-row reference's (its own rows), each same-row reference's (its root's).
 const keys=await observedPairKeys(b,jobId,state),strict=strictPairKeys(b.worker().realm.runtime),distinct=new Set(keys.values());
 const byId=new Map(state.entries.map(entry=>[entry.id,entry])),ownRow=state.entries.filter(entry=>entry.projectReference&&entry.artifactManifestSha256!==byId.get(entry.projectReference.checkpointId)?.artifactManifestSha256);
 const unstrict=plain(state.entries.filter(entry=>!strict.has(keys.get(entry.id))).map(entry=>state.entries.indexOf(entry)+' '+entry.label));
 assert.deepEqual(unstrict,[],'HISTORY_PROOF_OBSERVED_PAIR_ORACLE: every in-session version holds a strict pair before its export');
 assert.deepEqual(s.actions,OBSERVED_CUSTODY_COUNTS,'HISTORY_PROOF_OBSERVED_COUNT_ORACLE: the in-session checks per action');
 // The Saved view made from an own-row 'Previous project' reference's rows
 // shares that reference's pair.
 const shared=state.entries.findLast(entry=>entry.label==='Saved view'&&ownRow.includes(entry)),sharedWith=shared&&state.entries[state.entries.indexOf(shared)-1];
 assert.ok(shared&&sharedWith.label==='Previous project'&&keys.get(shared.id)===keys.get(sharedWith.id),'HISTORY_PROOF_OBSERVED_FIXTURE_ORACLE: a Saved view sharing a Previous project reference\'s rows');
 rows.set('HISTORY-PROOF-OBSERVED-CUSTODY-SESSION-PAIRS',{entries:state.entries.length,pairs:distinct.size,pairsStrict:[...distinct].filter(key=>strict.has(key)).length,ownRowReferences:ownRow.length,actions:s.actions});
 // The hosted round trip: export, the current view captured, the backup
 // staged and imported in the same session, and the same staged import in a
 // fresh page and worker over a copy of the rows.
 const backup=await b.store.exportPackage(jobId),recovery=(await backupBody(backup)).recovery,exportedIds=recovery.entries.map(entry=>entry.id);
 await observedSave(b.page,s.p,18);
 const staged=await b.store.stageBackupImport({jobId,blob:backup,rawFilename:'observed.closed-loop.json.gz',mediaType:backup.type||'application/octet-stream',expectedProjectRevision:s.p.revision,expectedStateSha256:s.p.projectSha256,expectedStagingId:null});
 const ledgerOf=()=>ownLedger(b.worker().realm.runtime),holding={rows:copyRows(b.rows,b.page),ledger:ledgerOf().save()};
 const reset=()=>{for(const [name,data] of holding.rows)b.rows.set(name,new Map([...data].map(([key,value])=>[key,b.page.copy(value)])));ledgerOf().restore(holding.ledger);};
 const importBoth=async label=>{
  const before=copyRows(b.rows,b.page),options={passphrase:null,pendingBackupImport:{jobId,stagingId:staged.stagingId}};
  b.resetCounts();const same=await observedImportOutcome(b,jobId,exportedIds,()=>b.store.importPackage(backup,options)),counts={...b.counts(),importHitIds:[...b.counts().importHitIds],restoredRootIds:[...b.counts().restoredRootIds]};
  const fresh=browser(source,before),other=await observedImportOutcome(fresh,jobId,exportedIds,()=>fresh.store.importPackage(backup,options));
  assert.deepEqual(same,other,'HISTORY_PROOF_OBSERVED_TIER2_ORACLE '+label+': the same-session import must equal a fresh page and worker\'s import');
  assert.equal(counts.observedDerivations,0,'HISTORY_PROOF_OBSERVED_COUNT_ORACLE '+label+': an import derives no pair under the observed custody');
  // Every version of this import a checkpoint consumed: no History selection
  // (no pair derived or carried under the restricted custody) in the import.
  assert.equal(counts.historySelections,0,'HISTORY_PROOF_OBSERVED_COUNT_ORACLE '+label+': an import of consumed versions makes no History selection');
  return {same,counts};
 };
 const happy=await importBoth('same-session');
 assert.equal(happy.same.ok,true,'HISTORY_PROOF_OBSERVED_TIER2_ORACLE: the same-session import succeeds');
 // The imported revision keeps the backup's projection (its receipt derived
 // under the observation, the superseded file UNKNOWN, its observation
 // instant and every gate checkedAt), so the page's activation of it
 // (refreshProjectProjection in the page realm) validates and writes nothing:
 // no 'Readiness refreshed' version.
 const exportedProject=(await backupBody(backup)).project,imported=await b.store.readProject(jobId),gateTimes=project=>Object.values(project.stages||{}).map(stage=>stage?.gate?.checkedAt??null);
 const receiptPreserved=isDeepStrictEqual(plain(imported.projectData.applicationProjection),plain(exportedProject.projectData.applicationProjection))&&isDeepStrictEqual(gateTimes(plain(imported)),gateTimes(exportedProject));
 assert.ok(receiptPreserved,'HISTORY_PROOF_OBSERVED_IMPORT_PROJECTION_ORACLE: the imported revision keeps the backup\'s projection, its observation instant and every gate checkedAt');
 const activated=await b.store.refreshProjectProjection(jobId,{expectedProjectRevision:imported.revision,expectedStateSha256:imported.projectSha256});
 const activationWrote=activated.revision!==imported.revision||activated.projectSha256!==imported.projectSha256,readinessRefreshed=historyOf(b.rows,jobId).entries.filter(entry=>entry.label==='Readiness refreshed').length;
 assert.ok(!activationWrote&&readinessRefreshed===0,'HISTORY_PROOF_OBSERVED_IMPORT_PROJECTION_ORACLE: the page\'s activation of the imported revision writes nothing ('+JSON.stringify({activationWrote,readinessRefreshed})+')');
 const activeRoot=recovery.entries.find(entry=>entry.id===recovery.activeId)?.projectReference?.checkpointId||recovery.activeId;
 assert.ok(happy.counts.importHits===recovery.entries.length-1&&!happy.counts.importHitIds.includes(recovery.activeId),'HISTORY_PROOF_OBSERVED_TIER2_ORACLE: every version but the active one is served at Tier 2 ('+happy.counts.importHits+' of '+recovery.entries.length+')');
 assert.ok(happy.counts.restoredRoots===1&&happy.counts.restoredRootIds[0]===activeRoot&&happy.counts.decodes<=2,'HISTORY_PROOF_OBSERVED_TIER2_ORACLE: only the active version\'s root is restored, and at most two snapshots are decoded');
 assert.ok(happy.counts.importHitIds.includes(shared.id),'HISTORY_PROOF_OBSERVED_TIER2_ORACLE: the Saved view sharing its rows is served through the shared pair');
 assert.ok(happy.counts.derived===OBSERVED_IMPORT_CHECKS.derived&&happy.counts.compat===OBSERVED_IMPORT_CHECKS.compat,'HISTORY_PROOF_OBSERVED_COUNT_ORACLE: the same-session import runs only its active version\'s checks');
 rows.set('HISTORY-PROOF-OBSERVED-CUSTODY-IMPORT',{entries:recovery.entries.length,importHits:happy.counts.importHits,restoredRoots:happy.counts.restoredRoots,decodes:happy.counts.decodes,derived:happy.counts.derived,compat:happy.counts.compat,observedDerivations:0,historySelections:0,retainedHits:happy.counts.retainedHits,sharedViewServed:true,receiptPreserved,activationWrote,readinessRefreshed,identical:true});
 // The import's fallback read of its prior: the active file row damaged (its
 // byte reference names other bytes), so the prior's preparation fails and
 // the retained version is read cold, still deriving no pair under the
 // observed custody.
 reset();
 const damaged=b.rows.get('artifacts').get(instruction.artifactId);b.rows.get('artifacts').set(instruction.artifactId,b.page.copy({...damaged,byteReference:{...damaged.byteReference,sha256:'f'.repeat(64)}}));
 const fallback=await importBoth('fallback');
 rows.set('HISTORY-PROOF-OBSERVED-CUSTODY-IMPORT-FALLBACK',{ok:fallback.same.ok,code:fallback.same.code??null,retainedHits:fallback.counts.retainedHits,observedDerivations:0,historySelections:0,identical:true});
 // After the pairs and counts above (whose oracles detect a pair site
 // derived under the overlay only first): a refusal only the restricted
 // custody raises, and the import's own first use of a local version no
 // checkpoint consumed.
 rows.set('HISTORY-PROOF-OBSERVED-CUSTODY-RESTRICTED-REFUSAL',await observedRestrictedRefusal(context));
 const firstUse=await observedImportFirstUse(context);
 rows.set('HISTORY-PROOF-OBSERVED-CUSTODY-IMPORT-FIRST-USE',firstUse.accepted);
 rows.set('HISTORY-PROOF-OBSERVED-CUSTODY-IMPORT-REFUSAL-import-first-use',firstUse.refused);
 for(const caseId of OBSERVED_CUSTODY_CASES)emit(caseId,rows.get(caseId));
}
export const OBSERVED_CUSTODY_CASES=Object.freeze(['HISTORY-PROOF-OBSERVED-CUSTODY-SESSION-PAIRS','HISTORY-PROOF-OBSERVED-CUSTODY-IMPORT','HISTORY-PROOF-OBSERVED-CUSTODY-IMPORT-FALLBACK','HISTORY-PROOF-OBSERVED-CUSTODY-IMPORT-FIRST-USE','HISTORY-PROOF-OBSERVED-CUSTODY-OVERLAY-REFUSAL','HISTORY-PROOF-OBSERVED-CUSTODY-RESTRICTED-REFUSAL','HISTORY-PROOF-OBSERVED-CUSTODY-IMPORT-REFUSAL-first-use','HISTORY-PROOF-OBSERVED-CUSTODY-IMPORT-REFUSAL-previous-reference','HISTORY-PROOF-OBSERVED-CUSTODY-IMPORT-REFUSAL-import-first-use','HISTORY-PROOF-OBSERVED-CUSTODY-VALIDATORS-CHANGED','HISTORY-PROOF-OBSERVED-CUSTODY-FIRST-USE-VALIDATORS','HISTORY-PROOF-OBSERVED-CUSTODY-SELECTION-ERROR']);

const SECTION_RUNNERS=Object.freeze({'export':exportSection,'import':importSection,'mid-operation':midOperationSection,'nested':nestedSection,'permissive-writer':permissiveWriterSection,'credential':credentialSection,'watchdog':watchdogSection,'pair-descriptors':pairDescriptorSection,'minting':mintingSection,'realms':realmsSection,'unconfirmed-export':unconfirmedExportSection,'input-capture':inputCaptureSection,'observed-custody':observedCustodySection,'retained-checkpoint':retainedCheckpointSection,'digest-spans':digestSpansSection,'input-checks':inputChecksSection,'restored-roots':restoredRootsSection,'active-roots':activeRootsSection,'restored-conflicts':restoredConflictsSection,'restored-unbound':restoredUnboundSection});
assert.deepEqual(Object.keys(SECTION_RUNNERS),[...HISTORY_PROOF_SECTIONS]);
assert.deepEqual(Object.values(HISTORY_PROOF_SUITES).flatMap(suite=>suite.sections),[...HISTORY_PROOF_SECTIONS],'HISTORY_PROOF_SUITE_ORACLE: the suites partition the sections in order');
// The implementation faults one suite owns: those whose sections it runs.
export const historyProofSuiteFaults=suite=>Object.fromEntries(Object.entries(HISTORY_PROOF_FAULTS).filter(([,{sections}])=>sections.every(name=>HISTORY_PROOF_SUITES[suite].sections.includes(name))));
assert.deepEqual(Object.keys(HISTORY_PROOF_SUITES).flatMap(suite=>Object.keys(historyProofSuiteFaults(suite))).sort(),Object.keys(HISTORY_PROOF_FAULTS).sort(),'HISTORY_PROOF_SUITE_ORACLE: every fault belongs to exactly one suite');

// suite: the sections run when neither a fault nor sections are given.
export async function verifyHistoryProofReuse({fault=null,sections=null,suite='verify-history-proof-reuse.mjs'}={}){
 let production=fs.readFileSync('project-store.js','utf8');
 if(fault){assert.ok(HISTORY_PROOF_FAULTS[fault],'Unknown history proof fault: '+fault);production=HISTORY_PROOF_FAULTS[fault].apply(production);}
 const selected=sections||(fault?HISTORY_PROOF_FAULTS[fault].sections:HISTORY_PROOF_SUITES[suite].sections);
 // shared: state that sections of one run compute once (restoredContext).
 const source=observed(production),cases=[],emit=(caseId,details={})=>cases.push({caseId,result:'PASS',...details}),timings={},shared={};
 for(const name of selected){const started=performance.now();await SECTION_RUNNERS[name]({source,production,emit,faultMode:Boolean(fault),shared});timings[name]=Math.round(performance.now()-started);}
 return {result:'PASS',synthetic:true,actualBrowser:false,transactionAdapter:true,storageWorkerRealm:true,productionSourceSha256:sha(fs.readFileSync('project-store.js','utf8')),watchdogMs:HISTORY_WATCHDOG_MS,sections:[...selected],sectionMs:timings,caseCount:cases.length,cases};
}

// One suite's command: its sections, then each of its faults (--fault=<name>
// runs one of them alone and exits 1 once its oracle detects it).
export async function runHistoryProofSuite(suite,argv=process.argv){
 const {marker}=HISTORY_PROOF_SUITES[suite],owned=historyProofSuiteFaults(suite);
 const requested=argv.find(arg=>arg.startsWith('--fault='))?.slice(8)||null;
 if(requested){assert.ok(Object.hasOwn(owned,requested),'Unknown '+suite+' fault: '+requested);await verifyHistoryProofReuse({fault:requested});console.log(JSON.stringify({fault:requested,detected:false}));process.exitCode=1;return;}
 const result=await verifyHistoryProofReuse({suite}),faults=[];
 // Each intended fault reruns only the sections holding its oracle.
 for(const [name,{oracle,sections}]of Object.entries(owned)){
  // A fault whose edit no longer applies is never counted as detected.
  await assert.rejects(()=>verifyHistoryProofReuse({fault:name}),error=>error?.code==='ERR_ASSERTION'&&String(error.message).includes(oracle)&&!String(error.message).includes('HISTORY_PROOF_ANCHOR_ORACLE'),'HISTORY_PROOF_INTENDED_FAULT_ORACLE '+name);
  faults.push({fault:name,detected:true,oracle,sections:[...sections]});
 }
 console.log(JSON.stringify({[marker]:{...result,faults}},null,1));
}

if(import.meta.url===pathToFileURL(process.argv[1]||'').href)await runHistoryProofSuite('verify-history-proof-reuse.mjs');
