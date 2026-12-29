// Reader for the exact STORE-only format emitted by project-store.js handoffArchive.
// The unsigned package binds bytes and records an authorization ID. The sender
// must separately check the current application's positive authorization.
const MAX_BYTES = 8 * 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hexDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function requireValid(condition) {
  if (!condition) throw new Error('Invalid stage package.');
}
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
  return n;
});
function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ -1) >>> 0;
}
async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
}

// hash.js uses Unicode scalar order, not JS property insertion or UTF-16 order.
function scalarCompare(a, b) {
  let i = 0;
  while (i < a.length && i < b.length) {
    const cp = a.codePointAt(i), other = b.codePointAt(i);
    if (cp !== other) return cp - other;
    i += cp > 65535 ? 2 : 1;
  }
  return a.length - b.length;
}
function canonical(value, depth = 0) {
  requireValid(depth <= 128);
  if (Array.isArray(value)) return '[' + value.map(v => canonical(v, depth + 1)).join(',') + ']';
  if (object(value)) {
    const entries = Object.keys(value).sort(scalarCompare).map(k =>
      canonical(k, depth + 1) + ':' + canonical(value[k], depth + 1));
    return '{' + entries.join(',') + '}';
  }
  if (typeof value === 'string') requireValid(!/[\ud800-\udfff]/u.test(value));
  if (typeof value === 'number') requireValid(Number.isSafeInteger(value) && !Object.is(value, -0));
  return JSON.stringify(value);
}
const hashValue = value => sha256(encoder.encode(canonical(value)));

function safePath(path) {
  requireValid(path === path.normalize('NFC') && !/^[A-Za-z]:/.test(path));
  requireValid(!/[\\\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ufeff]/u.test(path));
  for (const segment of path.split('/')) {
    const normalized = segment.normalize('NFKC');
    requireValid(normalized && !/[. ]$/.test(normalized) && !/[\\/\u2044\u2215\u29f8]/u.test(normalized));
  }
}

function readArchive(input) {
  requireValid(input instanceof Uint8Array && input.byteLength >= 22 && input.byteLength <= MAX_BYTES);
  // Detach from caller-owned views before yielding to any digest operation.
  const data = new Uint8Array(input), view = new DataView(data.buffer);
  const u16 = i => view.getUint16(i, true), u32 = i => view.getUint32(i, true);
  const end = data.length - 22, central = u32(end + 16), count = u16(end + 8);
  requireValid(u32(end) === 0x06054b50 && !u32(end + 4) && !u16(end + 20));
  requireValid(count >= 2 && count < 65535 && u16(end + 10) === count);
  requireValid(central + u32(end + 12) === end && count * 46 <= end - central);
  const files = new Map(), seen = new Set();
  let offset = 0, dir = central, previous = '';
  for (let i = 0; i < count; i++) {
    requireValid(offset + 30 <= central && dir + 46 <= end);
    requireValid(u32(offset) === 0x04034b50 && u32(dir) === 0x02014b50);
    requireValid(u16(offset + 4) === 20 && u16(offset + 6) === 0x800 && u32(offset + 8) === 0);
    requireValid(u16(offset + 12) === 33 && u16(offset + 28) === 0);
    // The writer repeats local version through name length in the central entry.
    requireValid(u16(dir + 4) === 20 && u32(dir + 42) === offset);
    for (let j = 4; j < 28; j++) requireValid(data[offset + j] === data[dir + j + 2]);
    for (let j = 30; j < 42; j++) requireValid(data[dir + j] === 0);
    const length = u16(offset + 26), size = u32(offset + 18), start = offset + 30 + length;
    requireValid(length && u32(offset + 22) === size && start + size <= central && dir + 46 + length <= end);
    const name = data.subarray(offset + 30, start);
    for (let j = 0; j < length; j++) requireValid(name[j] === data[dir + 46 + j]);
    const path = decoder.decode(name), folded = path.normalize('NFKC').toUpperCase().toLowerCase();
    safePath(path);
    requireValid(scalarCompare(previous, path) < 0 && !seen.has(folded));
    const bytes = data.subarray(start, start + size);
    requireValid(crc32(bytes) === u32(offset + 14));
    files.set(path, bytes);
    seen.add(folded);
    previous = path;
    offset = start + size;
    dir += 46 + length;
  }
  requireValid(offset === central && dir === end && files.has('manifest.json') && files.has('instruction.txt'));
  return files;
}

function checkHandoff(m) {
  const h = m.handoff;
  requireValid(m.schema === 'closed-loop-handoff-container/1' && m.archiveProfile === 'closed-loop-archive-profile/1');
  requireValid(m.verificationPackageSchema === 'closed-loop-verification-package/1' && m.projectSchema === 'closed-loop-project/3');
  requireValid(m.responseSchema === 'closed-loop-stage-response/3' && m.contractProfileId === 'closed-loop-completion-profile/1');
  requireValid(nonempty(m.jobId) && Number.isInteger(m.stage) && m.stage >= 1 && m.stage <= 30 && nonempty(m.operation));
  requireValid(h.containerContractVersion === m.schema && h.recipient === 'OpenAI Responses API' && h.provider === 'OpenAI');
  const ids = h.disclosureAuthorizationIds;
  requireValid(Array.isArray(ids) && ids.length === 1 && typeof ids[0] === 'string' && /^HUMAN-DECISION-[a-z0-9]{32}$/.test(ids[0]));
  for (const row of [m, h]) {
    if (Object.hasOwn(row, 'allowed')) requireValid(row.allowed === true);
    if (Object.hasOwn(row, 'authorization')) requireValid(row.authorization?.allowed === true);
  }
  for (const key of ['packageId', 'operationReservationId', 'challengeNonce']) {
    requireValid(nonempty(m[key]) && m[key] === h[key]);
  }
  requireValid(Number.isSafeInteger(m.reservationRevision) && m.reservationRevision >= 0 && m.scope.projectRevision === m.reservationRevision);
  requireValid(Array.isArray(m.attachmentSlots) && canonical(m.attachmentSlots) === canonical(h.attachmentSlots));
  const expected = h.expectedStructuredResponse;
  requireValid(expected.schema === m.responseSchema && expected.stage === m.stage && expected.operation === m.operation &&
    expected.filename === 'response.json' && expected.contractSha256 === m.responseContractSha256);
}

async function checkInstruction(m, bytes, member) {
  const text = decoder.decode(bytes), instruction = m.instruction, identity = m.promptIdentity;
  requireValid(text.endsWith('\n') && !text.includes('\r') && !text.startsWith('\ufeff'));
  requireValid(member.authority === 'APPLICATION_INSTRUCTION' && member.role === 'AUTHORITATIVE_INSTRUCTION' && member.mediaType === 'text/plain');
  requireValid(nonempty(m.instructionId) && m.instructionId === member.artifactId && m.instructionId === m.handoff.promptArtifactId);
  requireValid(hexDigest(identity.contextSignature) && canonical(instruction.scope) === canonical(m.scope));
  for (const key of ['instructionId', 'bodySha256', 'contractSha256', 'contextSignature']) requireValid(identity[key] === instruction[key]);
  requireValid(m.instructionId === identity.instructionId && instruction.bodySha256 === member.sha256 && instruction.fullTextSha256 === member.sha256);
  requireValid(m.instructionFullTextSha256 === member.sha256 && m.handoff.promptSha256 === member.sha256 && m.handoff.promptByteLength === bytes.length);
  requireValid(object(m.responseContract) && identity.contractSha256 === m.responseContractSha256 && await hashValue(m.responseContract) === m.responseContractSha256);
  requireValid(text.includes('\nINSTRUCTION_ID: ' + m.instructionId + '\nCONTRACT_SHA256: ' + m.responseContractSha256 +
    '\nCONTEXT_SIGNATURE: ' + identity.contextSignature + '\nOPERATION: ' + m.operation + '\nPROJECT_REVISION: ' + m.reservationRevision + '\n'));
  requireValid(text.includes('\nPACKAGE_ID: ' + m.packageId + '\nOPERATION_RESERVATION_ID: ' + m.operationReservationId + '\nCHALLENGE_NONCE: ' + m.challengeNonce + '\n'));
  requireValid(text.includes('\nATTACHMENT_SLOTS_SHA256: ' + await hashValue(m.attachmentSlots) + '\n'));
}

function checkMembers(m, archive) {
  const members = new Map(), listed = new Map(), sent = new Set();
  requireValid(Array.isArray(m.members) && m.members.length === archive.size - 1);
  let previous = '';
  for (const member of m.members) {
    const path = member.canonicalPath;
    // manifest.members is ordered by JS string order, ZIP entries by UTF-8 bytes.
    requireValid(typeof path === 'string' && previous < path && path !== 'manifest.json' && archive.has(path));
    requireValid(member.required === true && member.hashAlgorithm === 'SHA-256' && hexDigest(member.sha256));
    requireValid(member.byteSize === archive.get(path).byteLength && nonempty(member.artifactId) && nonempty(member.role));
    requireValid(member.availability === 'BYTES_PERSISTED_AND_VERIFIED' && nonempty(member.mediaType) && !/[\x00-\x1f\x7f]/.test(member.mediaType));
    requireValid(['PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED','UNKNOWN'].includes(member.disclosureClassification));
    members.set(path, member);
    previous = path;
  }
  requireValid(Array.isArray(m.handoff.filesToSend) && m.handoff.filesToSend.length === members.size);
  for (const {roleId, ...identity} of m.handoff.filesToSend) {
    const path = identity.canonicalPath;
    requireValid(nonempty(roleId) && !sent.has(path) && members.has(path) && canonical(identity) === canonical(members.get(path)));
    sent.add(path);
  }
  const bind = (path, identity, authority) => {
    const member = members.get(path);
    requireValid(member && !listed.has(path) && member.authority === authority);
    for (const key of ['byteSize', 'sha256', 'mediaType', 'filename']) requireValid(member[key] === identity[key]);
    if (authority !== 'APPLICATION_CONTEXT') requireValid(member.artifactId === identity.artifactId);
    listed.set(path, member);
  };
  requireValid(Array.isArray(m.artifacts) && Array.isArray(m.contextFiles) && Array.isArray(m.retryFiles));
  for (const file of m.artifacts) {
    const path = 'artifacts/' + file.artifactId + '/' + file.filename.replaceAll('\\', '/').normalize('NFC');
    bind(path, file, 'CANONICAL_ARTIFACT');
    requireValid(members.get(path).role === file.role && members.get(path).disclosureClassification === file.disclosureClassification);
  }
  for (const file of m.contextFiles) {
    requireValid(file.path === 'context.json' && file.mediaType === 'application/json');
    bind(file.path, file, 'APPLICATION_CONTEXT');
  }
  for (const file of m.retryFiles) {
    const path = 'retry/' + file.rawResponseId + '/' + file.artifactId + '/' + file.filename.replaceAll('\\', '/').normalize('NFC');
    requireValid(file.canonicalPath === path && file.role === 'NONCANONICAL_RETRY_INPUT');
    bind(path, file, 'UNTRUSTED_NONCANONICAL_PRIOR_WORK');
    requireValid(members.get(path).rawResponseId === file.rawResponseId && members.get(path).role === file.role);
  }
  requireValid(listed.size + 1 === members.size && members.has('instruction.txt'));
  return members;
}

export async function readStagePackage(bytes) {
  try {
    const archive = readArchive(bytes);
    const text = decoder.decode(archive.get('manifest.json'));
    const manifest = JSON.parse(text);
    // Equality rejects duplicate keys, noncanonical numbers and hidden/trailing data.
    requireValid(object(manifest) && canonical(manifest) + '\n' === text);
    const {packageManifestSha256, ...subject} = manifest;
    requireValid(hexDigest(packageManifestSha256) && await hashValue(subject) === packageManifestSha256);
    checkHandoff(manifest);
    const members = checkMembers(manifest, archive);
    const files = [];
    for (const [path, data] of archive) {
      const member = members.get(path);
      if (path !== 'manifest.json') requireValid(await sha256(data) === member.sha256);
      files.push({path, bytes:data, mediaType:member?.mediaType ?? 'application/json'});
    }
    await checkInstruction(manifest, archive.get('instruction.txt'), members.get('instruction.txt'));
    return {manifest, files};
  } catch {
    // Never reflect raw file names, JSON snippets or other project content.
    throw Object.assign(new Error('Invalid or unauthorized CLRT stage package.'), {code:'INVALID_STAGE_PACKAGE'});
  }
}
