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
    expect(workflow).toContain('/usr/share/dotnet');
    expect(workflow).toContain('/usr/share/swift');
    expect(workflow).toContain('/usr/local/.ghcup');
    expect(workflow).toContain('/opt/hostedtoolcache/CodeQL');
    expect(workflow).toContain('name: Enable KVM for the Android emulator');
  });

  it('runs the Android E2E body as one fail-fast shell script', () => {
    const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
    const script = readFileSync(new URL('./android-e2e-ci.sh', import.meta.url), 'utf8');

    expect(workflow).toContain('script: scripts/android-e2e-ci.sh');
    expect(script).toContain('set -euo pipefail');
    expect(script).toContain('trap cleanup_e2e EXIT');
    expect(script).toContain('return 1');
    expect(script).toContain('.maestro/gateway-recovery.yml');
  });

  it('builds the shared domain package before a clean-checkout Android bundle', () => {
    const buildScript = readFileSync(new URL('./e2e-android-build.mjs', import.meta.url), 'utf8');
    const domainBuild = buildScript.indexOf("run('pnpm', ['--filter', '@veloway/domain', 'build'])");
    const expoBuild = buildScript.indexOf("'run:android'");

    expect(domainBuild).toBeGreaterThan(-1);
    expect(expoBuild).toBeGreaterThan(domainBuild);
  });

  it('allows a cold native build to finish without starving the emulator', () => {
    const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
    const buildScript = readFileSync(new URL('./e2e-android-build.mjs', import.meta.url), 'utf8');

    expect(workflow).toContain('timeout-minutes: 75');
    expect(buildScript).toContain('timeout: 45 * 60_000');
    expect(buildScript).toContain("CMAKE_BUILD_PARALLEL_LEVEL: '2'");
    expect(buildScript).toContain('-Dorg.gradle.workers.max=2');
  });
});
