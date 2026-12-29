import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const source=fs.readFileSync(new URL('./test-project-store-runtime.mjs',import.meta.url),'utf8');
const anchor="const result=parse(Array.isArray(item)?'[]':'{}');seen.set(item,result);",localImport="from './verifier-runtime.mjs'";
assert.equal(source.split(anchor).length,2,'PUBLICATION_SPARSE_ADAPTER_SINGLE_ANCHOR');
assert.equal(source.split(localImport).length,2,'PUBLICATION_ADAPTER_IMPORT_SINGLE_ANCHOR');
// This is an explicit test-adapter correction, not a production store change.
// Native structured clone retains trailing holes; the original helper does not.
const corrected=source.replace(anchor,"const result=parse(Array.isArray(item)?'[]':'{}');if(Array.isArray(item))result.length=item.length;seen.set(item,result);");
const loaded=corrected.replace(localImport,'from '+JSON.stringify(new URL('./verifier-runtime.mjs',import.meta.url).href));
const sha=body=>createHash('sha256').update(body).digest('hex');
export const publicationAdapterDerivation=Object.freeze({originalSha256:sha(source),correctedBodySha256:sha(corrected),executedModuleSha256:sha(loaded),changes:Object.freeze(['Preserve array length before existing enumerable-key clone.','Resolve the actual verifier-runtime import against this test module.']),productionChanged:false,nativeIndexedDBClaim:false});
const actual=await import('data:text/javascript;base64,'+Buffer.from(loaded).toString('base64'));
export const projectStoreRuntime=actual.projectStoreRuntime;
