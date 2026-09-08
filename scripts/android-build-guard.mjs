import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ANDROID_BUILD_TIMEOUT_MS = 12 * 60_000;
export const MINIMUM_BUILD_START_BYTES = 8 * 1024 ** 3;
export const MINIMUM_INCREMENTAL_BUILD_START_BYTES = 4 * 1024 ** 3;
export const MINIMUM_BUILD_RESERVE_BYTES = 2 * 1024 ** 3;

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOBILE_DIRECTORY = path.join(REPOSITORY_ROOT, 'apps', 'mobile');
const ANDROID_DIRECTORY = path.join(MOBILE_DIRECTORY, 'android');
const ANDROID_GRADLEW = path.join(ANDROID_DIRECTORY, 'gradlew');
const DEBUG_APK = path.join(ANDROID_DIRECTORY, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
const BUILD_LOCK_FILE = path.join(REPOSITORY_ROOT, '.git', 'ridekorea-android-build.lock');
const BUILD_STATE_FILE = path.join(REPOSITORY_ROOT, '.git', 'ridekorea-android-build-state.json');
const NATIVE_INPUT_PATHS = [
  'apps/mobile/.env.local',
  'apps/mobile/app.config.ts',
  'apps/mobile/app.constants.json',
  'apps/mobile/package.json',
  'pnpm-lock.yaml',
];
const SUPPORTED_ARCHITECTURES = new Set(['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64']);

function gibibytes(bytes) {
  return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}

function availableRepositoryDiskBytes() {
  const stats = statfsSync(REPOSITORY_ROOT);
  return Number(stats.bavail) * Number(stats.bsize);
}

export function assertBuildCanStart(availableBytes, requiredBytes = MINIMUM_BUILD_START_BYTES) {
  if (!Number.isFinite(availableBytes) || availableBytes < requiredBytes) {
    throw new Error(
      `Android 빌드를 시작할 디스크 공간이 부족합니다: ${gibibytes(availableBytes)} 사용 가능, `
      + `${gibibytes(requiredBytes)} 이상 필요. 빌드를 시작하지 않았습니다.`,
    );
  }
}

export function minimumBuildStartBytes({ hasNativeProject, previousFingerprint, fingerprint, forceClean }) {
  return hasNativeProject && !forceClean && previousFingerprint === fingerprint
    ? MINIMUM_INCREMENTAL_BUILD_START_BYTES
    : MINIMUM_BUILD_START_BYTES;
}

export function buildAbortReason({ elapsedMs, availableBytes }) {
  if (elapsedMs >= ANDROID_BUILD_TIMEOUT_MS) {
    return `Android 빌드가 전체 제한 ${ANDROID_BUILD_TIMEOUT_MS / 60_000}분을 초과해 자동 중단되었습니다.`;
  }
  if (!Number.isFinite(availableBytes) || availableBytes < MINIMUM_BUILD_RESERVE_BYTES) {
    return `Android 빌드 중 남은 디스크가 ${gibibytes(availableBytes)}로 줄어 자동 중단되었습니다.`;
  }
  return undefined;
}

export function selectAndroidArchitecture(deviceAbi) {
  const normalized = deviceAbi?.trim();
  return SUPPORTED_ARCHITECTURES.has(normalized) ? normalized : 'x86_64';
}

export function fingerprintNativeInputs(entries) {
  const hash = createHash('sha256');
  for (const [name, contents] of [...entries].sort(([left], [right]) => left.localeCompare(right))) {
    hash.update(name);
    hash.update('\0');
    hash.update(contents);
    hash.update('\0');
  }
  return hash.digest('hex');
}

export function shouldSkipCleanRebuild({ requestedMode, forceClean, hasNativeProject, previousFingerprint, fingerprint }) {
  return requestedMode === 'rebuild'
    && !forceClean
    && hasNativeProject
    && typeof previousFingerprint === 'string'
    && previousFingerprint === fingerprint;
}

function currentNativeFingerprint() {
  return fingerprintNativeInputs(NATIVE_INPUT_PATHS.map((relativePath) => {
    const absolutePath = path.join(REPOSITORY_ROOT, relativePath);
    return [relativePath, existsSync(absolutePath) ? readFileSync(absolutePath) : ''];
  }));
}

function readJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return {};
  }
}

function processIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function acquireBuildLock() {
  mkdirSync(path.dirname(BUILD_LOCK_FILE), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const descriptor = openSync(BUILD_LOCK_FILE, 'wx', 0o600);
      writeFileSync(descriptor, `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })}\n`);
      closeSync(descriptor);
      return;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const owner = readJson(BUILD_LOCK_FILE);
      if (processIsAlive(owner.pid)) {
        throw new Error(`Android 빌드가 이미 실행 중입니다 (PID ${owner.pid}). 중복 빌드를 시작하지 않았습니다.`);
      }
      rmSync(BUILD_LOCK_FILE, { force: true });
    }
  }
  throw new Error('Android 빌드 잠금을 만들 수 없습니다.');
}

function releaseBuildLock() {
  const owner = readJson(BUILD_LOCK_FILE);
  if (owner.pid === process.pid) rmSync(BUILD_LOCK_FILE, { force: true });
}

function readCommand(command, args) {
  const result = spawnSync(command, args, {
    cwd: REPOSITORY_ROOT,
    encoding: 'utf8',
    stdio: 'pipe',
    timeout: 10_000,
  });
  return !result.error && result.status === 0 ? result.stdout?.trim() ?? '' : '';
}

function readyAndroidDevices() {
  return readCommand('adb', ['devices'])
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim().split(/\s+/, 2))
    .filter(([, state]) => state === 'device')
    .map(([serial]) => serial);
}

function detectBuildTarget() {
  const devices = readyAndroidDevices();
  const serial = devices[0];
  const abi = serial ? readCommand('adb', ['-s', serial, 'shell', 'getprop', 'ro.product.cpu.abi']) : undefined;
  return { serial, architecture: selectAndroidArchitecture(abi) };
}

function terminateProcessGroup(child, signal) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error?.code !== 'ESRCH') throw error;
  }
}

async function runGuardedStep(label, command, args, { cwd = REPOSITORY_ROOT, deadline, env = {} }) {
  const remainingMs = deadline - Date.now();
  const initialReason = buildAbortReason({
    elapsedMs: ANDROID_BUILD_TIMEOUT_MS - remainingMs,
    availableBytes: availableRepositoryDiskBytes(),
  });
  if (initialReason) throw new Error(initialReason);

  console.log(`\n▶ ${label} (남은 제한 ${(remainingMs / 60_000).toFixed(1)}분)`);
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      detached: true,
      env: { ...process.env, ...env },
      stdio: 'inherit',
    });
    let stopReason;
    let forceKillTimer;

    const requestStop = (reason) => {
      if (stopReason) return;
      stopReason = reason;
      terminateProcessGroup(child, 'SIGTERM');
      forceKillTimer = setTimeout(() => terminateProcessGroup(child, 'SIGKILL'), 5_000);
    };
    const timeoutTimer = setTimeout(() => requestStop(
      `Android 빌드가 전체 제한 ${ANDROID_BUILD_TIMEOUT_MS / 60_000}분을 초과해 자동 중단되었습니다.`,
    ), Math.max(1, remainingMs));
    const diskTimer = setInterval(() => {
      const reason = buildAbortReason({ elapsedMs: Date.now() - (deadline - ANDROID_BUILD_TIMEOUT_MS), availableBytes: availableRepositoryDiskBytes() });
      if (reason) requestStop(reason);
    }, 5_000);
    const forwardSignal = (signal) => requestStop(`Android 빌드가 ${signal} 신호로 중단되었습니다.`);
    const onSigint = () => forwardSignal('SIGINT');
    const onSigterm = () => forwardSignal('SIGTERM');
    process.once('SIGINT', onSigint);
    process.once('SIGTERM', onSigterm);

    const cleanup = () => {
      clearTimeout(timeoutTimer);
      clearInterval(diskTimer);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      process.off('SIGINT', onSigint);
      process.off('SIGTERM', onSigterm);
    };
    child.once('error', (error) => {
      cleanup();
      reject(error);
    });
    child.once('exit', (code, signal) => {
      cleanup();
      if (stopReason) reject(new Error(stopReason));
      else if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(' ')} 실패 (exit ${code ?? signal ?? 'unknown'})`));
    });
  });
}

function parseArguments(args) {
  const requestedMode = args[0] ?? 'build';
  if (!['build', 'rebuild'].includes(requestedMode)) {
    throw new Error(`알 수 없는 Android 빌드 모드입니다: ${requestedMode}`);
  }
  const flags = new Set(args.slice(1));
  for (const flag of flags) {
    if (!['--force-clean', '--no-install'].includes(flag)) throw new Error(`알 수 없는 옵션입니다: ${flag}`);
  }
  if (flags.has('--force-clean') && requestedMode !== 'rebuild') {
    throw new Error('--force-clean은 rebuild 모드에서만 사용할 수 있습니다.');
  }
  return { requestedMode, forceClean: flags.has('--force-clean'), noInstall: flags.has('--no-install') };
}

async function runAndroidBuild(args = process.argv.slice(2)) {
  const { requestedMode, forceClean, noInstall } = parseArguments(args);
  const startedAt = Date.now();
  const deadline = startedAt + ANDROID_BUILD_TIMEOUT_MS;
  const initialFingerprint = currentNativeFingerprint();
  const initialState = readJson(BUILD_STATE_FILE);
  assertBuildCanStart(availableRepositoryDiskBytes(), minimumBuildStartBytes({
    hasNativeProject: existsSync(ANDROID_GRADLEW),
    previousFingerprint: initialState.nativeFingerprint,
    fingerprint: initialFingerprint,
    forceClean,
  }));
  acquireBuildLock();

  try {
    await runGuardedStep('모바일 공개 환경 검사', 'pnpm', ['app:env'], { deadline });
    await runGuardedStep('공유 도메인 빌드', 'pnpm', ['--filter', '@veloway/domain', 'build'], { deadline });

    const fingerprint = currentNativeFingerprint();
    const previousState = readJson(BUILD_STATE_FILE);
    const hasNativeProject = existsSync(ANDROID_GRADLEW);
    const skipClean = shouldSkipCleanRebuild({
      requestedMode,
      forceClean,
      hasNativeProject,
      previousFingerprint: previousState.nativeFingerprint,
      fingerprint,
    });
    const nativeInputsChanged = previousState.nativeFingerprint !== fingerprint;

    if (skipClean) console.log('✓ 네이티브 설정이 이전 성공 빌드와 같아 clean rebuild를 생략합니다.');
    if (!hasNativeProject || (requestedMode === 'rebuild' && !skipClean) || nativeInputsChanged) {
      assertBuildCanStart(availableRepositoryDiskBytes());
      const prebuildArgs = ['--filter', '@veloway/mobile', 'exec', 'expo', 'prebuild', '--platform', 'android'];
      if (requestedMode === 'rebuild' && !skipClean) prebuildArgs.push('--clean');
      prebuildArgs.push('--no-install');
      await runGuardedStep(
        requestedMode === 'rebuild' && !skipClean ? 'Android 네이티브 프로젝트 재생성' : 'Android 네이티브 설정 동기화',
        'pnpm',
        prebuildArgs,
        { deadline },
      );
    }

    const target = detectBuildTarget();
    const gradleEnvironment = {
      CMAKE_BUILD_PARALLEL_LEVEL: '4',
      ORG_GRADLE_PROJECT_reactNativeArchitectures: target.architecture,
      GRADLE_OPTS: `${process.env.GRADLE_OPTS ?? ''} -Dorg.gradle.workers.max=4 -Dorg.gradle.vfs.watch=false`.trim(),
    };
    console.log(`✓ Android ABI 제한: ${target.architecture}${target.serial ? ` (${target.serial})` : ' (연결 기기 없음)'}`);
    await runGuardedStep('Android debug APK 빌드', ANDROID_GRADLEW, [
      '-p', ANDROID_DIRECTORY,
      'app:assembleDebug',
      '--no-daemon',
      '--console=plain',
      `-PreactNativeArchitectures=${target.architecture}`,
    ], { deadline, env: gradleEnvironment });

    if (!existsSync(DEBUG_APK)) throw new Error(`Android APK 결과를 찾지 못했습니다: ${DEBUG_APK}`);
    writeFileSync(BUILD_STATE_FILE, `${JSON.stringify({
      nativeFingerprint: fingerprint,
      architecture: target.architecture,
      completedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    }, null, 2)}\n`, { mode: 0o600 });

    const installSerial = target.serial ?? readyAndroidDevices()[0];
    if (!noInstall && installSerial) {
      await runGuardedStep('Android APK 설치', 'adb', ['-s', installSerial, 'install', '-r', DEBUG_APK], { deadline });
    } else if (!noInstall) {
      console.log('! 연결된 Android 기기가 없어 APK 설치는 생략했습니다. pnpm app:dev로 기기를 준비한 뒤 다시 실행하세요.');
    }

    console.log(`\n✓ Android 빌드 완료: ${((Date.now() - startedAt) / 1_000).toFixed(1)}초`);
    console.log(`APK: ${path.relative(REPOSITORY_ROOT, DEBUG_APK)}`);
  } finally {
    releaseBuildLock();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runAndroidBuild().catch((error) => {
    console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
    console.error('긴 빌드는 자동 재시도하지 않습니다. 원인을 해결한 뒤 같은 명령을 한 번만 다시 실행하세요.');
    process.exitCode = 1;
  });
}
