import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {projectStoreRuntime} from './test-project-store-runtime.mjs';

const embeddedModules={
  aes:[39025,'be13b617cfff1d583f616c0ce97147cebd9bf101cf893f027cc18c3a54bd3a2f'],
  baseN:[5068,'08175e677127132340002bdb63dd19ba41c0baae546936032c7d6a6335e219b6'],
  cipher:[6695,'9dbfb9e9a02a128c9092faf78462221b9092ef0f3555da7ea1f6002aab4819a8'],
  cipherModes:[29716,'904c168aecdfdf07afce4e38bdc9e0a8f3a799274b8c36d0adae3439a83324a8'],
  forge:[200,'4300955cc75f3cb5b71287b0fa37ec07d3a6bb721a9f6f8b7db19328801046bf'],
  // Forge util with its unused setImmediate/nextTick initialization omitted.
  util:[67074,'60c65ed70c2255446751e578df380acb05149817c6f6e6e7c577a6f56e3320fd']
};
export async function verifyIncrementalProtectedBackup(){
  const source=fs.readFileSync('project-store.js','utf8');
  for(const [id,[byteLength,expected]] of Object.entries(embeddedModules)){
    const marker="modules['./"+id+"']=function(module,exports,require){\n";
    assert.equal(source.split(marker).length,2);
    const body=Buffer.from(source.slice(source.indexOf(marker)+marker.length));
    assert.equal(body.subarray(byteLength,byteLength+4).toString(),'\n};\n','PINNED_BACKUP_CIPHER_MODULE_END: '+id);
    const contents=body.subarray(0,byteLength);
    assert.equal(crypto.createHash('sha256').update(contents).digest('hex'),expected,'PINNED_BACKUP_CIPHER_MODULE_ORACLE: '+id);
  }
  // Exercise the large-file route using smaller differential vectors. The
  // native API verifies exact ciphertext, tag and plaintext independently.
  const instrumented=source.replace('const PROTECTED_NATIVE_BUFFER_BYTES=8*1024*1024;', 'const PROTECTED_NATIVE_BUFFER_BYTES=0;')
    .replace('const ENCRYPTED_EXPORT_PROFILE=', 'globalThis.backupProbe={incrementalBackupEncryption,decryptPackage};const ENCRYPTED_EXPORT_PROFILE=')
    .replace('try{if(retain)output.push(new Blob([plain]));}', 'try{if(retain){globalThis.retainedPlaintext+=plain.length;output.push(new Blob([plain]));}}');
  const {runtime,store}=projectStoreRuntime({sourceOverrides:{'project-store.js':instrumented}});
  const {incrementalBackupEncryption,decryptPackage}=runtime.backupProbe;
  const passphrase='disposable differential input',salt=crypto.randomBytes(16),iv=crypto.randomBytes(12),aad=crypto.randomBytes(32);
  const key=crypto.pbkdf2Sync(passphrase,salt,600000,32,'sha256');
  const lengths=[1,15,16,17,49151,49152,49153,98304,98321];
  let last;
  for(const length of lengths){
    const original=crypto.randomBytes(length),input=new Blob([original]);
    const native=crypto.createCipheriv('aes-256-gcm',key,iv);native.setAAD(aad);
    const expected=Buffer.concat([native.update(original),native.final()]);
    const {encoded,tag}=await incrementalBackupEncryption(input,passphrase,salt,iv,aad);
    assert.equal(await encoded.text(),expected.toString('base64'),'STREAMING_CIPHER_WINDOW_ORACLE');
    assert.deepEqual(Buffer.from(tag),native.getAuthTag(),'STREAMING_CIPHER_TAG_ORACLE');
    const envelope={...store.ENCRYPTED_EXPORT_PROFILE,salt:salt.toString('hex'),iv:iv.toString('hex'),manifestSha256:aad.toString('hex'),ciphertextLength:length,authenticationTag:native.getAuthTag().toString('hex'),ciphertext:expected.toString('base64')};
    runtime.retainedPlaintext=0;
    const restored=await decryptPackage(new Blob([JSON.stringify(envelope)]),passphrase);
    assert.deepEqual(Buffer.from(await restored.blob.arrayBuffer()),original);
    assert.equal(runtime.retainedPlaintext+length%16,length,'STREAMING_AUTHENTICATED_OUTPUT_ORACLE');
    last=envelope;
  }
  for(const field of ['authenticationTag','manifestSha256','ciphertext']){
    const original=last[field],damaged={...last,[field]:(original[0]==='a'?'b':'a')+original.slice(1)};
    runtime.retainedPlaintext=0;
    await assert.rejects(decryptPackage(new Blob([JSON.stringify(damaged)]),passphrase),error=>error.code==='BACKUP_AUTHENTICATION_FAILED');
    assert.equal(runtime.retainedPlaintext,0,'NO_UNAUTHENTICATED_PLAINTEXT_ORACLE');
  }
  return {upstreamModules:5,derivedModules:1,wireLengths:lengths,rejectedBeforePlaintextRetention:3};
}
