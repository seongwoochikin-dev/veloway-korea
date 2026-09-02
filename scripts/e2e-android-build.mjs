import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAdbDevices, parseEnvText, REPOSITORY_ROOT } from './app-runtime.mjs';
import { seedE2E } from './e2e-seed.mjs';

const E2E_APP_ID = 'kr.co.ridekr.app.e2e';
const E2E_APK_PATH = path.join(
  REPOSITORY_ROOT,
  'apps',
  'mobile',
  'android',
  'app',
  'build',
  'outputs',
  'apk',
  'release',
  'app-release.apk',
);
const mobileEnvPath = path.join(REPOSITORY_ROOT, 'apps', 'mobile', '.env.local');
const mobileEnv = existsSync(mobileEnvPath) ? parseEnvText(readFileSync(mobileEnvPath, 'utf8')) : {};

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? REPOSITORY_ROOT,
    stdio: options.stdio ?? 'inherit',
    encoding: options.stdio === 'pipe' ? 'utf8' : undefined,
    timeout: options.timeout ?? 20 * 60_000,
    env: { ...process.env, ...options.env },
  });
  if (result.error || result.status !== 0) throw new Error(`${command} ${args.join(' ')} 실패`);
  return result.stdout ?? '';
}

async function compileE2EApp() {
  const seeded = await seedE2E();
  const env = {
    // The E2E APK only runs on the x86_64 CI/local emulator. Compile it before
    // starting QEMU so native compilation cannot starve the emulator.
    ORG_GRADLE_PROJECT_reactNativeArchitectures: 'x86_64',
    CMAKE_BUILD_PARALLEL_LEVEL: '4',
    GRADLE_OPTS: `${process.env.GRADLE_OPTS ?? ''} -Dorg.gradle.workers.max=4 -Dorg.gradle.vfs.watch=false`.trim(),
    RIDEKOREA_E2E: 'true',
    EXPO_PUBLIC_E2E_MODE: 'true',
    EXPO_PUBLIC_E2E_EMAIL: seeded.email,
    EXPO_PUBLIC_E2E_PASSWORD: seeded.password,
    EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: seeded.publishableKey,
    EXPO_PUBLIC_ROUTING_API_URL: 'http://127.0.0.1:4100',
    EXPO_PUBLIC_ROUTING_TIMEOUT_MS: '1200',
    EXPO_PUBLIC_NAVER_MAP_CLIENT_ID:
      process.env.EXPO_PUBLIC_NAVER_MAP_CLIENT_ID ?? mobileEnv.EXPO_PUBLIC_NAVER_MAP_CLIENT_ID,
  };
  if (!env.EXPO_PUBLIC_NAVER_MAP_CLIENT_ID) throw new Error('E2E 빌드용 Naver 지도 Client ID가 없습니다.');
  // A clean CI checkout has no generated workspace output. Build the shared
  // package here so this command never depends on `pnpm verify` running first.
  run('pnpm', ['--filter', '@veloway/domain', 'build']);
  run('pnpm', [
    '--filter', '@veloway/mobile', 'exec', 'expo', 'prebuild',
    '--platform', 'android', '--clean', '--no-install',
  ], { env });
  run('./gradlew', ['app:assembleRelease', '--no-daemon', '--stacktrace'], {
    cwd: path.join(REPOSITORY_ROOT, 'apps', 'mobile', 'android'),
    env,
    timeout: 45 * 60_000,
  });
  if (!existsSync(E2E_APK_PATH)) throw new Error(`E2E APK 생성 결과를 찾지 못했습니다: ${E2E_APK_PATH}`);
  console.log(`✓ ${E2E_APP_ID} 테스트 APK 빌드 완료`);
}

function installE2EApp() {
  if (!existsSync(E2E_APK_PATH)) throw new Error(`설치할 E2E APK가 없습니다: ${E2E_APK_PATH}`);
  const device = parseAdbDevices(run('adb', ['devices'], { stdio: 'pipe' })).find((entry) => entry.state === 'device');
  if (!device) throw new Error('E2E APK를 설치할 Android 에뮬레이터가 없습니다.');

  run('adb', ['-s', device.serial, 'install', '-r', E2E_APK_PATH]);
  for (const port of [4100, 54321]) run('adb', ['-s', device.serial, 'reverse', `tcp:${port}`, `tcp:${port}`]);
  run('adb', ['-s', device.serial, 'shell', 'monkey', '-p', E2E_APP_ID, '-c', 'android.intent.category.LAUNCHER', '1']);
  console.log(`✓ ${E2E_APP_ID} 테스트 APK 설치·실행 완료`);
}

async function main() {
  const mode = process.argv[2];
  if (mode === '--compile-only') {
    await compileE2EApp();
    return;
  }
  if (mode === '--install-only') {
    installE2EApp();
    return;
  }
  if (mode !== undefined) throw new Error(`알 수 없는 E2E Android 옵션입니다: ${mode}`);
  await compileE2EApp();
  installE2EApp();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`✗ ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  });
}
