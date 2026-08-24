import { describe, expect, it } from 'vitest';
import { splitUtf8, utf8ByteLength } from './secureChunks';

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
