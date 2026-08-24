import { describe, expect, it, vi } from 'vitest';
import { TtlCache } from './cache.js';

describe('TtlCache', () => {
  it('expires entries and evicts the oldest entry', () => {
    vi.useFakeTimers();
    const cache = new TtlCache<number>(100, 2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe(2);
    vi.advanceTimersByTime(101);
    expect(cache.get('b')).toBeUndefined();
    vi.useRealTimers();
  });
});
