const DEFAULT_CHUNK_SIZE_BYTES = 1800;
const MAX_SOURCE_KEY_CODE_POINTS = 128;

function encodeSecureStoreKey(key: string): string {
  const characters = Array.from(key);
  if (characters.length > MAX_SOURCE_KEY_CODE_POINTS) {
    throw new RangeError(`SecureStore keys must not exceed ${MAX_SOURCE_KEY_CODE_POINTS} code points`);
  }
  const encoded = characters.map((character) => (character.codePointAt(0) ?? 0).toString(36)).join('.');
  return `ridekr.${encoded || 'empty'}`;
}

export function secureStoreMetadataKey(key: string): string {
  return `${encodeSecureStoreKey(key)}.chunks`;
}

export function secureStoreChunkKey(key: string, index: number): string {
  if (!Number.isInteger(index) || index < 0) throw new RangeError('index must be a non-negative integer');
  return `${encodeSecureStoreKey(key)}.${index}`;
}

function utf8Bytes(character: string): number {
  const codePoint = character.codePointAt(0) ?? 0;
  if (codePoint < 0x80) return 1;
  if (codePoint < 0x800) return 2;
  if (codePoint < 0x10000) return 3;
  return 4;
}

export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const character of value) bytes += utf8Bytes(character);
  return bytes;
}

export function splitUtf8(value: string, maxBytes = DEFAULT_CHUNK_SIZE_BYTES): string[] {
  if (!Number.isInteger(maxBytes) || maxBytes < 4) throw new RangeError('maxBytes must be an integer of at least 4');
  const chunks: string[] = [];
  let chunk = '';
  let chunkBytes = 0;
  for (const character of value) {
    const characterBytes = utf8Bytes(character);
    if (chunk && chunkBytes + characterBytes > maxBytes) {
      chunks.push(chunk);
      chunk = '';
      chunkBytes = 0;
    }
    chunk += character;
    chunkBytes += characterBytes;
  }
  chunks.push(chunk);
  return chunks;
}
