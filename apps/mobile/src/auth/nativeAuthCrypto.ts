import { CryptoDigestAlgorithm, digest, getRandomValues } from 'expo-crypto';
import { installAuthCrypto } from './installAuthCrypto';

installAuthCrypto(globalThis, {
  getRandomValues,
  digest: (algorithm, data) => {
    const name = algorithm.toUpperCase();
    if (name !== 'SHA-256') return Promise.reject(new Error('Unsupported auth digest'));
    return digest(CryptoDigestAlgorithm.SHA256, data as BufferSource);
  },
});
