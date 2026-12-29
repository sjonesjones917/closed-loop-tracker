import assert from 'node:assert/strict';
import {createDecipheriv,pbkdf2Sync} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';

const ticketPrefix='encryptedExportTicket:',noncePrefix='encryptedExportNonce:';
export async function verifyProtectedExportQuota(){
 const r=projectStoreRuntime({storageWorker:false}),s=r.store,id='PROTECTED-RECOVERY-QUOTA',password='fixture backup password';
 let project=r.core.createBlankState(id);r.engine.ensureShape(project);r.engine.recalculate(project);
 project=await s.writeProject(project,{expectedProjectRevision:0});
 const open=r.runtime.openStorageTransaction;
 let full=false,tail=Promise.resolve(),refusedWrites=0;
 // Native IDB serializes overlapping read/write reservations. Give the
 // snapshot-based test adapter that same ordering for these META owners.
 r.runtime.openStorageTransaction=async(names,mode)=>{
  let release=null;
  if(mode==='readwrite'&&names==='meta'){
   const before=tail;tail=new Promise(resolve=>{release=resolve;});await before;
  }
  const tx=await open(names,mode);
  for(const method of ['abort','commit']){
   const original=tx[method].bind(tx);tx[method]=()=>{try{return original();}finally{release?.();}};
  }
  const original=tx.objectStore.bind(tx);
  tx.objectStore=name=>{
   const store=original(name),put=store.put.bind(store);
   store.put=row=>{
    if(full){refusedWrites++;throw new DOMException('Origin storage is full','QuotaExceededError');}
    return put(row);
   };
   return store;
  };return tx;
 };
 const exportProtected=options=>s.exportPackage(id,{passphrase:password,...options});
 const meta=()=>r.rows.get('meta'),keys=prefix=>[...meta().keys()].filter(key=>key.startsWith(prefix)).sort();
 await exportProtected();
 const receipt=await s.metaGet('lastVerifiedExport:'+id),initialTickets=keys(ticketPrefix),permanent=keys(noncePrefix);
 assert.equal(initialTickets.length,3);assert.equal(permanent.length,4);
 await assert.rejects(()=>s.metaPut(initialTickets[0],{}),e=>e.code==='BACKUP_NONCE_WRITE_RESERVED');
 await assert.rejects(()=>s.metaPut(permanent[0],{}),e=>e.code==='BACKUP_NONCE_WRITE_RESERVED');
 full=true;
 r.runtime.__closedLoopStorageFault='during-backup-protection';
 try{await assert.rejects(exportProtected,e=>e.code==='INJECTED_STORAGE_FAILURE');}finally{delete r.runtime.__closedLoopStorageFault;}
 const first=initialTickets[0],ticket=meta().get(first),markerKey=noncePrefix+first.slice(ticketPrefix.length),marker=meta().get(markerKey);
 meta().set(first,{...ticket,value:{...ticket.value,iv:'wrong length'}});
 await assert.rejects(exportProtected,e=>e.code==='BACKUP_NONCE_RESERVATION_INVALID');
 meta().set(first,ticket);meta().set(markerKey,{...marker,value:{...marker.value,ticketKey:initialTickets[1]}});
 await assert.rejects(exportProtected,e=>e.code==='BACKUP_NONCE_RESERVATION_INVALID');
 meta().set(markerKey,marker);
 assert.deepEqual(keys(ticketPrefix),initialTickets);
 const results=await Promise.allSettled(Array.from({length:4},()=>exportProtected()));
 const successes=results.filter(row=>row.status==='fulfilled'),failures=results.filter(row=>row.status==='rejected');
 assert.equal(successes.length,3);assert.equal(failures.length,1);assert.ok(s.isStoreFullError(failures[0].reason));
 const consumed=[];
 for(const {value:blob} of successes){
  assert.equal(s.exportWasRecorded(blob),false);
  const body=JSON.parse(await blob.text());
  const key=pbkdf2Sync(password,Buffer.from(body.salt,'hex'),body.iterations,32,'sha256');
  const decrypt=createDecipheriv('aes-256-gcm',key,Buffer.from(body.iv,'hex'));
  decrypt.setAuthTag(Buffer.from(body.authenticationTag,'hex'));decrypt.setAAD(Buffer.from(body.manifestSha256,'hex'));
  const packageBody=JSON.parse(gunzipSync(Buffer.concat([decrypt.update(Buffer.from(body.ciphertext,'base64')),decrypt.final()])).toString());
  assert.equal(packageBody.project.job.JOB_ID,id);
  consumed.push(ticketPrefix+body.salt+':'+body.iv);
 }
 assert.deepEqual(consumed.sort(),initialTickets);assert.deepEqual(keys(ticketPrefix),[]);assert.deepEqual(keys(noncePrefix),permanent);
 assert.deepEqual(await s.metaGet('lastVerifiedExport:'+id),receipt);
 assert.equal((await s.readProject(id)).projectSha256,project.projectSha256);
 full=false;await exportProtected();assert.equal(keys(ticketPrefix).length,3);
 full=true;const receiptBefore=await s.metaGet('lastVerifiedExport:'+id);
 await assert.rejects(()=>exportProtected({requireReceipt:true}),e=>s.isStoreFullError(e));
 assert.equal(keys(ticketPrefix).length,2);assert.deepEqual(await s.metaGet('lastVerifiedExport:'+id),receiptBefore);
 assert.ok(refusedWrites>0);
 return {status:'PASS',concurrentProtectedExports:3,exhausted:1,corruptReservationsRejected:2,authenticatedIndependentDecryptions:3,receiptRequiredRefused:true};
}
if(import.meta.url===new URL(process.argv[1], 'file://'+process.cwd()+'/').href)console.log(JSON.stringify(await verifyProtectedExportQuota()));
