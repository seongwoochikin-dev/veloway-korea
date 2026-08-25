import { describe, expect, it } from 'vitest';
import {
  secureStoreChunkKey,
  secureStoreMetadataKey,
  splitUtf8,
  utf8ByteLength,
} from './secureChunks';

describe('SecureStore keys', () => {
  it('encodes application and Supabase keys using Android-compatible characters', () => {
    const sourceKeys = ['veloway:route-draft:v1', 'sb-project-auth-token', '한강🚲', ''];
    const generatedKeys = sourceKeys.flatMap((key) => [
      secureStoreMetadataKey(key),
      secureStoreChunkKey(key, 0),
    ]);

    expect(generatedKeys.every((key) => key.length > 0 && /^[A-Za-z0-9._-]+$/.test(key))).toBe(true);
    expect(new Set(generatedKeys).size).toBe(generatedKeys.length);
  });

  it('rejects invalid chunk indexes', () => {
    expect(() => secureStoreChunkKey('draft', -1)).toThrow(RangeError);
    expect(() => secureStoreChunkKey('draft', 0.5)).toThrow(RangeError);
  });

  it('rejects source keys above the supported code-point count', () => {
    expect(() => secureStoreMetadataKey('a'.repeat(129))).toThrow(RangeError);
  });
});

describe('splitUtf8', () => {
  it('round trips Korean and supplementary Unicode without splitting code points', () => {
    const source = '한강🚲'.repeat(500);
    const chunks = splitUtf8(source, 64);

    expect(chunks.join('')).toBe(source);
    expect(chunks.every((chunk) => utf8ByteLength(chunk) <= 64)).toBe(true);
  });

  it('round trips an empty string through one SecureStore-compatible chunk', () => {
    expect(splitUtf8('')).toEqual(['']);
  });

  it('rejects a chunk size too small for one Unicode code point', () => {
    expect(() => splitUtf8('🚲', 3)).toThrow(RangeError);
  });
});
