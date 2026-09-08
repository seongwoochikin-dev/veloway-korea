import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Android E2E build pipeline', () => {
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
    const maestroRunner = readFileSync(new URL('./maestro-run.mjs', import.meta.url), 'utf8');

    expect(workflow).toContain('script: scripts/android-e2e-ci.sh');
    expect(script).toContain('set -euo pipefail');
    expect(script).toContain('trap cleanup_e2e EXIT');
    expect(script).toContain('return 1');
    expect(script).toContain('.maestro/gateway-recovery.yml');
    expect(script).toContain('run_recorded_flow ridekorea-e2e-authenticated.mp4');
    expect(script).not.toContain('ridekorea-e2e-main.mp4');
    expect(maestroRunner).toContain("requireCommand('maestro', ['--version'], 60_000)");
    expect(workflow).toContain('include-hidden-files: true');
  });

  it('builds the shared domain package before a clean-checkout Android bundle', () => {
    const buildScript = readFileSync(new URL('./e2e-android-build.mjs', import.meta.url), 'utf8');
    const domainBuild = buildScript.indexOf("run('pnpm', ['--filter', '@veloway/domain', 'build'])");
    const expoBuild = buildScript.indexOf("['app:assembleRelease', '--no-daemon', '--stacktrace']");

    expect(domainBuild).toBeGreaterThan(-1);
    expect(expoBuild).toBeGreaterThan(domainBuild);
  });

  it('compiles before QEMU starts so a cold native build cannot starve the emulator', () => {
    const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
    const buildScript = readFileSync(new URL('./e2e-android-build.mjs', import.meta.url), 'utf8');
    const emulatorStep = workflow.indexOf('uses: reactivecircus/android-emulator-runner@');
    const compileStep = workflow.indexOf('run: pnpm e2e:android:build --compile-only');

    expect(workflow).toContain('timeout-minutes: 75');
    expect(compileStep).toBeGreaterThan(-1);
    expect(emulatorStep).toBeGreaterThan(compileStep);
    expect(buildScript).toContain("['app:assembleRelease', '--no-daemon', '--stacktrace']");
    expect(buildScript).toContain('timeout: 45 * 60_000');
    expect(buildScript).toContain("CMAKE_BUILD_PARALLEL_LEVEL: '4'");
    expect(buildScript).toContain('-Dorg.gradle.workers.max=4');
    expect(buildScript).toContain("mode === '--install-only'");
  });
});
