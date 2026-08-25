import { describe, expect, it } from 'vitest';
import { secureStoreChunkKey, secureStoreMetadataKey } from './secureChunks';
import { createSecureStoreAdapter, type SecureStoreLike } from './secureStoreAdapter';

class MemorySecureStore implements SecureStoreLike {
  readonly values = new Map<string, string>();
  failOnKeySuffix: string | null = null;
  failReadOnKeySuffix: string | null = null;
  failDeleteOnKeySuffix: string | null = null;

  constructor(private readonly allowLegacyKeys = false) {}

  private validate(key: string) {
    if (!this.allowLegacyKeys && !/^[A-Za-z0-9._-]+$/.test(key)) {
      throw new Error('Invalid SecureStore key');
    }
  }

  async getItemAsync(key: string) {
    this.validate(key);
    if (this.failReadOnKeySuffix && key.endsWith(this.failReadOnKeySuffix)) {
      throw new Error('simulated read failure');
    }
    return this.values.get(key) ?? null;
  }

  async setItemAsync(key: string, value: string) {
    this.validate(key);
    if (this.failOnKeySuffix && key.endsWith(this.failOnKeySuffix)) throw new Error('simulated write failure');
    this.values.set(key, value);
  }

  async deleteItemAsync(key: string) {
    this.validate(key);
    if (this.failDeleteOnKeySuffix && key.endsWith(this.failDeleteOnKeySuffix)) {
      throw new Error('simulated delete failure');
    }
    this.values.delete(key);
  }
}

describe('secureStoreAdapter', () => {
  it('round trips and removes multi-chunk values on Android-compatible keys', async () => {
    const store = new MemorySecureStore();
    const adapter = createSecureStoreAdapter(store);
    const value = '한강🚲'.repeat(1_000);

    await adapter.setItem('veloway:route-draft:v1', value);

    expect(await adapter.getItem('veloway:route-draft:v1')).toBe(value);
    expect([...store.values.keys()].every((key) => /^[A-Za-z0-9._-]+$/.test(key))).toBe(true);

    await adapter.removeItem('veloway:route-draft:v1');
    expect(store.values.size).toBe(0);
  });

  it('migrates legacy iOS chunks and deletes the old entries', async () => {
    const store = new MemorySecureStore(true);
    const adapter = createSecureStoreAdapter(store, { supportsLegacyKeys: true });
    const key = 'sb-project-auth-token';
    store.values.set(`${key}:chunks`, '2');
    store.values.set(`${key}:0`, 'refresh-');
    store.values.set(`${key}:1`, 'token');

    expect(await adapter.getItem(key)).toBe('refresh-token');
    expect([...store.values.keys()].some((storedKey) => storedKey.includes(':'))).toBe(false);

    await adapter.removeItem(key);
    expect(store.values.size).toBe(0);
  });

  it('skips invalid colon keys while migrating an Android-compatible legacy direct value', async () => {
    const store = new MemorySecureStore();
    const adapter = createSecureStoreAdapter(store, { supportsLegacyKeys: false });
    const key = 'sb-project-auth-token';
    store.values.set(key, 'legacy-session');

    expect(await adapter.getItem(key)).toBe('legacy-session');
    expect(store.values.has(key)).toBe(false);
    await expect(adapter.removeItem(key)).resolves.toBeUndefined();
  });

  it('returns and preserves a legacy value when migration cannot be written', async () => {
    const store = new MemorySecureStore(true);
    const adapter = createSecureStoreAdapter(store);
    const key = 'sb-project-auth-token';
    store.values.set(key, 'legacy-session');
    store.failOnKeySuffix = '.0';

    expect(await adapter.getItem(key)).toBe('legacy-session');
    expect(store.values.get(key)).toBe('legacy-session');
  });

  it('serializes migration with a concurrent sign-out', async () => {
    const store = new MemorySecureStore(true);
    const adapter = createSecureStoreAdapter(store);
    const key = 'sb-project-auth-token';
    store.values.set(key, 'legacy-session');
    const originalSet = store.setItemAsync.bind(store);
    let releaseWrite = () => {};
    let markWriteStarted = () => {};
    const writeStarted = new Promise<void>((resolve) => { markWriteStarted = resolve; });
    const writeReleased = new Promise<void>((resolve) => { releaseWrite = resolve; });
    let paused = false;
    store.setItemAsync = async (storedKey, value) => {
      if (!paused && storedKey.startsWith('ridekr.')) {
        paused = true;
        markWriteStarted();
        await writeReleased;
      }
      await originalSet(storedKey, value);
    };

    const migration = adapter.getItem(key);
    await writeStarted;
    const signOut = adapter.removeItem(key);
    releaseWrite();

    expect(await migration).toBe('legacy-session');
    await signOut;
    expect(store.values.size).toBe(0);
  });

  it('cleans incomplete new-format chunks and falls back to no session', async () => {
    const store = new MemorySecureStore();
    const adapter = createSecureStoreAdapter(store);
    const key = 'draft';
    store.values.set(secureStoreMetadataKey(key), '2');
    store.values.set(secureStoreChunkKey(key, 0), 'partial');

    expect(await adapter.getItem(key)).toBeNull();
    expect(store.values.size).toBe(0);
  });

  it('cleans partial new-format entries when a chunk write fails', async () => {
    const store = new MemorySecureStore();
    const adapter = createSecureStoreAdapter(store);
    store.failOnKeySuffix = '.1';

    await expect(adapter.setItem('draft', '가'.repeat(2_000))).rejects.toThrow('simulated write failure');
    expect(store.values.size).toBe(0);
  });

  it('preserves a valid session when a new-format chunk read fails transiently', async () => {
    const store = new MemorySecureStore();
    const adapter = createSecureStoreAdapter(store);
    const key = 'session';
    await adapter.setItem(key, 'refresh-token');
    const before = new Map(store.values);
    store.failReadOnKeySuffix = '.0';

    expect(await adapter.getItem(key)).toBeNull();
    expect(store.values).toEqual(before);
  });

  it('surfaces a legacy token deletion failure during sign-out', async () => {
    const store = new MemorySecureStore(true);
    const adapter = createSecureStoreAdapter(store);
    const key = 'sb-project-auth-token';
    store.values.set(key, 'legacy-session');
    store.failDeleteOnKeySuffix = key;

    await expect(adapter.removeItem(key)).rejects.toThrow('simulated delete failure');
    expect(store.values.get(key)).toBe('legacy-session');
  });

  it.each(['1e9', '007', ' 3', 'Infinity', '-1', '1025'])(
    'rejects malformed or excessive chunk metadata %s without allocating from it',
    async (metadata) => {
      const store = new MemorySecureStore();
      const adapter = createSecureStoreAdapter(store);
      const key = 'session';
      store.values.set(secureStoreMetadataKey(key), metadata);

      expect(await adapter.getItem(key)).toBeNull();
      expect(store.values.has(secureStoreMetadataKey(key))).toBe(false);
    },
  );

  it('removes all old chunks before writing a shorter replacement value', async () => {
    const store = new MemorySecureStore();
    const adapter = createSecureStoreAdapter(store);
    const key = 'draft';
    await adapter.setItem(key, '가'.repeat(2_000));
    expect(store.values.has(secureStoreChunkKey(key, 1))).toBe(true);

    await adapter.setItem(key, 'short');

    expect(await adapter.getItem(key)).toBe('short');
    expect(store.values.has(secureStoreChunkKey(key, 1))).toBe(false);
  });

  it('rejects values above the readable chunk limit without replacing existing data', async () => {
    const store = new MemorySecureStore();
    const adapter = createSecureStoreAdapter(store);
    const key = 'session';
    await adapter.setItem(key, 'existing-session');

    await expect(adapter.setItem(key, 'a'.repeat(1_800 * 1_024 + 1))).rejects.toThrow(RangeError);
    expect(await adapter.getItem(key)).toBe('existing-session');
  });
});
