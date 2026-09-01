import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseEmulatorAvdName } from './e2e-android-build.mjs';

describe('Expo Android device selection', () => {
  it('uses the AVD name reported by adb and ignores the protocol terminator', () => {
    expect(parseEmulatorAvdName('Pixel_7\nOK\n', 'emulator-5554')).toBe('Pixel_7');
    expect(parseEmulatorAvdName('OK\n', 'emulator-5554')).toBe('emulator-5554');
  });

  it('frees unused hosted-runner toolchains before launching the CI emulator', () => {
    const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');

    expect(workflow).toContain('name: Free disk space for the Android emulator');
    expect(workflow).toContain('sudo rm -rf /usr/share/dotnet /opt/ghc /usr/local/share/boost');
    expect(workflow).toContain('name: Enable KVM for the Android emulator');
  });
});
