import { describe, expect, it } from 'vitest';
import {
  ANDROID_BUILD_TIMEOUT_MS,
  MINIMUM_BUILD_RESERVE_BYTES,
  MINIMUM_BUILD_START_BYTES,
  assertBuildCanStart,
  buildAbortReason,
  fingerprintNativeInputs,
  selectAndroidArchitecture,
  shouldSkipCleanRebuild,
} from './android-build-guard.mjs';

describe('Android build guard', () => {
  it('fails before building when less than 8 GiB is available', () => {
    expect(() => assertBuildCanStart(MINIMUM_BUILD_START_BYTES - 1)).toThrow(/시작하지 않았습니다/);
    expect(() => assertBuildCanStart(MINIMUM_BUILD_START_BYTES)).not.toThrow();
  });

  it('stops at the total time limit or disk reserve', () => {
    expect(buildAbortReason({
      elapsedMs: ANDROID_BUILD_TIMEOUT_MS,
      availableBytes: MINIMUM_BUILD_START_BYTES,
    })).toMatch(/12분/);
    expect(buildAbortReason({
      elapsedMs: 1,
      availableBytes: MINIMUM_BUILD_RESERVE_BYTES - 1,
    })).toMatch(/디스크/);
    expect(buildAbortReason({
      elapsedMs: ANDROID_BUILD_TIMEOUT_MS - 1,
      availableBytes: MINIMUM_BUILD_RESERVE_BYTES,
    })).toBeUndefined();
  });

  it('builds only the connected device ABI and defaults to the local emulator ABI', () => {
    expect(selectAndroidArchitecture('arm64-v8a\n')).toBe('arm64-v8a');
    expect(selectAndroidArchitecture('x86_64')).toBe('x86_64');
    expect(selectAndroidArchitecture('unknown')).toBe('x86_64');
    expect(selectAndroidArchitecture()).toBe('x86_64');
  });

  it('produces a stable fingerprint independent of input order', () => {
    const first = fingerprintNativeInputs([['b', 'two'], ['a', 'one']]);
    const second = fingerprintNativeInputs([['a', 'one'], ['b', 'two']]);
    expect(first).toBe(second);
    expect(fingerprintNativeInputs([['a', 'changed'], ['b', 'two']])).not.toBe(first);
  });

  it('downgrades repeated clean rebuilds only after an identical successful build', () => {
    const base = {
      requestedMode: 'rebuild',
      forceClean: false,
      hasNativeProject: true,
      previousFingerprint: 'same',
      fingerprint: 'same',
    };
    expect(shouldSkipCleanRebuild(base)).toBe(true);
    expect(shouldSkipCleanRebuild({ ...base, forceClean: true })).toBe(false);
    expect(shouldSkipCleanRebuild({ ...base, fingerprint: 'changed' })).toBe(false);
    expect(shouldSkipCleanRebuild({ ...base, requestedMode: 'build' })).toBe(false);
  });
});
