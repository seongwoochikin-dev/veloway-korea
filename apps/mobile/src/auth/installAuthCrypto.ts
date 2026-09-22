// Supabase uses the Web Crypto surface for PKCE. Preserve native browser APIs
// and fill only the two operations needed on React Native.
export type AuthCryptoProvider = {
  getRandomValues: (values: Uint8Array | Uint32Array) => Uint8Array | Uint32Array;
  digest: (algorithm: string, data: ArrayBuffer | ArrayBufferView) => Promise<ArrayBuffer>;
};

type CryptoTarget = { crypto?: { getRandomValues?: unknown; subtle?: { digest?: unknown } } };

export function installAuthCrypto(target: CryptoTarget, provider: AuthCryptoProvider) {
  if (!target.crypto) Object.defineProperty(target, 'crypto', { value: {}, configurable: true });
  const crypto = target.crypto!;
  if (!crypto.getRandomValues) Object.defineProperty(crypto, 'getRandomValues', { value: provider.getRandomValues });
  if (!crypto.subtle) Object.defineProperty(crypto, 'subtle', { value: {} });
  if (!crypto.subtle!.digest) {
    Object.defineProperty(crypto.subtle, 'digest', {
      value: (algorithm: string | { name: string }, data: ArrayBuffer | ArrayBufferView) =>
        provider.digest(typeof algorithm === 'string' ? algorithm : algorithm.name, data),
    });
  }
}
