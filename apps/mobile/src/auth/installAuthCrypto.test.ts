import { describe, expect, it, vi } from 'vitest';
import { installAuthCrypto } from './installAuthCrypto';

describe('native PKCE crypto support', () => {
  it('installs secure randomness and SHA hashing when Web Crypto is missing', async () => {
    const digestResult = new ArrayBuffer(32);
    const provider = { getRandomValues: vi.fn((data: Uint8Array | Uint32Array) => data.fill(42)), digest: vi.fn().mockResolvedValue(digestResult) };
    const target = {} as { crypto: Crypto };
    installAuthCrypto(target, provider);
    const bytes = new Uint32Array(56);
    expect(target.crypto.getRandomValues(bytes)).toBe(bytes);
    expect(bytes.every((value) => value === 42)).toBe(true);
    const data = new Uint8Array([1, 2, 3]);
    expect(await target.crypto.subtle.digest({ name: 'SHA-256' }, data)).toBe(digestResult);
    expect(provider.digest).toHaveBeenCalledWith('SHA-256', data);
  });

  it('preserves existing browser implementations, including other subtle methods', () => {
    const getRandomValues = vi.fn();
    const digest = vi.fn();
    const otherMethod = vi.fn();
    const target = { crypto: { getRandomValues, subtle: { digest, otherMethod } } };
    const provider = { getRandomValues: vi.fn(), digest: vi.fn() };
    installAuthCrypto(target, provider);
    installAuthCrypto(target, provider);
    expect(target.crypto.getRandomValues).toBe(getRandomValues);
    expect(target.crypto.subtle.digest).toBe(digest);
    expect(target.crypto.subtle.otherMethod).toBe(otherMethod);
  });

  it('fills a missing digest without replacing existing random generation', () => {
    const getRandomValues = vi.fn();
    const target: { crypto: { getRandomValues: unknown; subtle?: { digest?: unknown } } } = { crypto: { getRandomValues } };
    installAuthCrypto(target, { getRandomValues: vi.fn(), digest: vi.fn() });
    expect(target.crypto.getRandomValues).toBe(getRandomValues);
    expect(typeof target.crypto.subtle?.digest).toBe('function');
  });
});
