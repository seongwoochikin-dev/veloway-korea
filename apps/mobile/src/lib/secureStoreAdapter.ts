import { secureStoreChunkKey, secureStoreMetadataKey, splitUtf8 } from './secureChunks';

const MAX_CHUNK_COUNT = 1_024;

export interface SecureStoreLike {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

type StoreRead =
  | { status: 'value'; value: string }
  | { status: 'missing' }
  | { status: 'error'; error: unknown };

type LegacyRead =
  | { status: 'value'; value: string }
  | { status: 'missing' }
  | { status: 'error' };

export interface SecureStoreAdapterOptions {
  supportsLegacyKeys?: boolean;
}

async function readEntry(store: SecureStoreLike, key: string): Promise<StoreRead> {
  try {
    const value = await store.getItemAsync(key);
    return value === null ? { status: 'missing' } : { status: 'value', value };
  } catch (error) {
    return { status: 'error', error };
  }
}

function parseChunkCount(value: string): number | null {
  if (!/^[1-9]\d{0,3}$/.test(value)) return null;
  const count = Number(value);
  return count <= MAX_CHUNK_COUNT ? count : null;
}

function isPlatformSafeKey(key: string): boolean {
  return /^[A-Za-z0-9._-]+$/.test(key);
}

async function deleteEntries(store: SecureStoreLike, keys: string[]): Promise<void> {
  const results = await Promise.allSettled(keys.map((key) => store.deleteItemAsync(key)));
  const failure = results.find((result) => result.status === 'rejected');
  if (failure?.status === 'rejected') throw failure.reason;
}

async function removeNewEntries(store: SecureStoreLike, key: string): Promise<void> {
  const metadataKey = secureStoreMetadataKey(key);
  const metadata = await readEntry(store, metadataKey);
  if (metadata.status === 'error') throw metadata.error;
  if (metadata.status === 'missing') return;

  const chunkCount = parseChunkCount(metadata.value);
  const keys = [metadataKey];
  if (chunkCount !== null) {
    keys.push(...Array.from({ length: chunkCount }, (_, index) => secureStoreChunkKey(key, index)));
  }
  await deleteEntries(store, keys);
}

async function readLegacyValue(
  store: SecureStoreLike,
  key: string,
  supportsLegacyKeys: boolean,
): Promise<LegacyRead> {
  const metadataKey = `${key}:chunks`;
  const metadata = supportsLegacyKeys || isPlatformSafeKey(metadataKey)
    ? await readEntry(store, metadataKey)
    : { status: 'missing' as const };
  if (metadata.status === 'value') {
    const chunkCount = parseChunkCount(metadata.value);
    if (chunkCount !== null) {
      const chunks = await Promise.all(
        Array.from({ length: chunkCount }, (_, index) => readEntry(store, `${key}:${index}`)),
      );
      if (chunks.some((chunk) => chunk.status === 'error')) return { status: 'error' };
      if (chunks.every((chunk) => chunk.status === 'value')) {
        return {
          status: 'value',
          value: chunks.map((chunk) => (chunk.status === 'value' ? chunk.value : '')).join(''),
        };
      }
    }
  } else if (metadata.status === 'error') {
    return { status: 'error' };
  }

  if (!supportsLegacyKeys && !isPlatformSafeKey(key)) return { status: 'missing' };
  const direct = await readEntry(store, key);
  if (direct.status === 'value') return { status: 'value', value: direct.value };
  return direct.status === 'error' ? { status: 'error' } : { status: 'missing' };
}

async function removeLegacyEntries(
  store: SecureStoreLike,
  key: string,
  supportsLegacyKeys: boolean,
): Promise<void> {
  const metadataKey = `${key}:chunks`;
  const metadata = supportsLegacyKeys || isPlatformSafeKey(metadataKey)
    ? await readEntry(store, metadataKey)
    : { status: 'missing' as const };
  const keys: string[] = [];

  if (metadata.status === 'value') {
    keys.push(metadataKey);
    const chunkCount = parseChunkCount(metadata.value);
    if (chunkCount !== null) {
      keys.push(...Array.from({ length: chunkCount }, (_, index) => `${key}:${index}`));
    }
  } else if (metadata.status === 'error') {
    throw metadata.error;
  }

  const direct = supportsLegacyKeys || isPlatformSafeKey(key)
    ? await readEntry(store, key)
    : { status: 'missing' as const };
  if (direct.status === 'value') {
    keys.push(key);
  } else if (direct.status === 'error') {
    throw direct.error;
  }

  await deleteEntries(store, keys);
}

async function writeNewEntries(store: SecureStoreLike, key: string, value: string): Promise<void> {
  const chunks = splitUtf8(value);
  if (chunks.length > MAX_CHUNK_COUNT) {
    throw new RangeError(`SecureStore values must not exceed ${MAX_CHUNK_COUNT} chunks`);
  }
  await removeNewEntries(store, key);
  try {
    // Sequential writes ensure rollback starts only after every attempted write has settled.
    for (const [index, chunk] of chunks.entries()) {
      await store.setItemAsync(secureStoreChunkKey(key, index), chunk);
    }
    await store.setItemAsync(secureStoreMetadataKey(key), String(chunks.length));
  } catch (error) {
    await Promise.allSettled([
      ...chunks.map((_, index) => store.deleteItemAsync(secureStoreChunkKey(key, index))),
      store.deleteItemAsync(secureStoreMetadataKey(key)),
    ]);
    throw error;
  }
}

export function createSecureStoreAdapter(
  store: SecureStoreLike,
  { supportsLegacyKeys = false }: SecureStoreAdapterOptions = {},
) {
  const operationTails = new Map<string, Promise<void>>();
  const legacyChecked = new Set<string>();

  function serialize<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = operationTails.get(key) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(operation);
    const tail = current.then(() => undefined, () => undefined);
    operationTails.set(key, tail);
    void tail.finally(() => {
      if (operationTails.get(key) === tail) operationTails.delete(key);
    });
    return current;
  }

  async function removeLegacyOnce(key: string): Promise<void> {
    if (legacyChecked.has(key)) return;
    try {
      await removeLegacyEntries(store, key, supportsLegacyKeys);
      legacyChecked.add(key);
    } catch {
      // Reading the current session must not fail only because stale-format cleanup failed.
    }
  }

  return {
    getItem(key: string): Promise<string | null> {
      return serialize(key, async () => {
        const metadataKey = secureStoreMetadataKey(key);
        const metadata = await readEntry(store, metadataKey);
        if (metadata.status === 'error') return null;

        if (metadata.status === 'value') {
          const chunkCount = parseChunkCount(metadata.value);
          if (chunkCount === null) {
            try {
              await deleteEntries(store, [metadataKey]);
            } catch {
              return null;
            }
          } else {
            const chunks = await Promise.all(
              Array.from({ length: chunkCount }, (_, index) =>
                readEntry(store, secureStoreChunkKey(key, index)),
              ),
            );
            // A transient SecureStore read error must never trigger destructive cleanup.
            if (chunks.some((chunk) => chunk.status === 'error')) return null;
            if (chunks.every((chunk) => chunk.status === 'value')) {
              await removeLegacyOnce(key);
              return chunks.map((chunk) => (chunk.status === 'value' ? chunk.value : '')).join('');
            }
            try {
              await removeNewEntries(store, key);
            } catch {
              return null;
            }
          }
        }

        const legacy = await readLegacyValue(store, key, supportsLegacyKeys);
        if (legacy.status === 'error') return null;
        if (legacy.status === 'missing') {
          await removeLegacyOnce(key);
          return null;
        }
        try {
          await writeNewEntries(store, key, legacy.value);
          await removeLegacyOnce(key);
        } catch {
          // Keep and return the readable legacy value when migration cannot be persisted.
        }
        return legacy.value;
      });
    },

    setItem(key: string, value: string): Promise<void> {
      return serialize(key, async () => {
        await writeNewEntries(store, key, value);
        await removeLegacyOnce(key);
      });
    },

    removeItem(key: string): Promise<void> {
      return serialize(key, async () => {
        await Promise.all([
          removeNewEntries(store, key),
          removeLegacyEntries(store, key, supportsLegacyKeys),
        ]);
        legacyChecked.add(key);
      });
    },
  };
}
