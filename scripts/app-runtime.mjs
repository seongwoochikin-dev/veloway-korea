import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MOBILE_PACKAGE_ID = 'kr.co.ridekr.app';
export const DEFAULT_AVD = process.env.RIDEKOREA_ANDROID_AVD ?? 'Pixel_7';
export const VALHALLA_URL = 'http://127.0.0.1:8002';
export const GATEWAY_URL = 'http://127.0.0.1:4100';
export const METRO_URL = 'http://127.0.0.1:8081';
export const STATE_FILE = path.join(REPOSITORY_ROOT, '.git', 'ridekorea-runtime.json');
export const LOG_DIRECTORY = path.join(REPOSITORY_ROOT, '.git', 'ridekorea-logs');

const MOBILE_ENV_FILE = path.join(REPOSITORY_ROOT, 'apps', 'mobile', '.env.local');
const VALHALLA_COMPOSE = path.join(REPOSITORY_ROOT, 'infra', 'valhalla', 'compose.local.yaml');
const VALHALLA_DATA = path.join(REPOSITORY_ROOT, 'infra', 'valhalla', 'data');
const REQUIRED_MOBILE_ENV = [
  'EXPO_PUBLIC_NAVER_MAP_CLIENT_ID',
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
];

export function parseEnvText(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator < 1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

export function validateMobileEnvironment(values) {
  const missing = REQUIRED_MOBILE_ENV.filter((key) => {
    const value = values[key]?.trim();
    return !value || /REPLACE_ME|YOUR_PROJECT|REQUIRED/i.test(value);
  });
  const routingUrl = values.EXPO_PUBLIC_ROUTING_API_URL || 'http://localhost:4100';
  let routingUrlValid = false;
  let supabaseUrlValid = false;
  try {
    const parsed = new URL(routingUrl);
    routingUrlValid = ['http:', 'https:'].includes(parsed.protocol);
  } catch {
    routingUrlValid = false;
  }
  try {
    const parsed = new URL(values.EXPO_PUBLIC_SUPABASE_URL ?? '');
    supabaseUrlValid = ['http:', 'https:'].includes(parsed.protocol);
  } catch {
    supabaseUrlValid = false;
  }
  return {
    ok: missing.length === 0 && routingUrlValid && supabaseUrlValid,
    missing,
    routingUrl,
    routingUrlValid,
    supabaseUrlValid,
  };
}

export function parseAdbDevices(output) {
  return output.split(/\r?\n/).slice(1).flatMap((line) => {
    const match = line.trim().match(/^(\S+)\s+(device|offline|unauthorized)\b/);
    return match ? [{ serial: match[1], state: match[2] }] : [];
  });
}

export function validateGatewayHealth(payload) {
  if (payload?.status !== 'ok') throw new Error('게이트웨이 health 상태가 ok가 아닙니다.');
  if (payload?.routingProvider !== 'valhalla') throw new Error('실제 실행 게이트는 Valhalla 공급자를 요구합니다.');
  if (typeof payload?.graphVersion !== 'string' || payload.graphVersion.length === 0) {
    throw new Error('게이트웨이 graphVersion이 비어 있습니다.');
  }
  return payload;
}

export function validateGatewayCanary(payload) {
  const candidates = payload?.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) throw new Error('경로 후보가 없습니다.');
  const first = candidates[0];
  if (!Number.isFinite(first?.distanceMeters) || first.distanceMeters < 6_000 || first.distanceMeters > 20_000) {
    throw new Error(`한강 canary 거리가 허용 범위를 벗어났습니다: ${first?.distanceMeters ?? 'unknown'}m`);
  }
  const coordinates = first?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) throw new Error('경로 좌표가 비어 있습니다.');
  if (typeof first?.graphVersion !== 'string' || first.graphVersion.length === 0) throw new Error('후보 graphVersion이 비어 있습니다.');
  if (first.graphVersion.startsWith('mock:')) throw new Error('실제 실행 게이트는 모의 경로 후보를 허용하지 않습니다.');
  return { candidateCount: candidates.length, distanceMeters: first.distanceMeters, graphVersion: first.graphVersion };
}

function command(commandName, args, options = {}) {
  const result = spawnSync(commandName, args, {
    cwd: REPOSITORY_ROOT,
    encoding: 'utf8',
    timeout: options.timeout ?? 120_000,
    stdio: options.stdio ?? 'pipe',
    env: { ...process.env, ...options.env },
  });
  if (result.error || result.status !== 0) {
    const detail = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
    throw new Error(`${commandName} ${args.join(' ')} 실패${detail ? `\n${detail}` : ''}`);
  }
  return result.stdout ?? '';
}

function commandAvailable(commandName, args = ['--version']) {
  const result = spawnSync(commandName, args, { stdio: 'ignore', timeout: 10_000 });
  return !result.error && result.status === 0;
}

async function requestJson(url, options = {}, timeoutMs = 5_000) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`${url} 응답 실패: HTTP ${response.status}`);
  return response.json();
}

async function isReachable(url, validator) {
  try {
    const payload = await requestJson(url);
    if (validator) validator(payload);
    return true;
  } catch {
    return false;
  }
}

async function metroIsReachable() {
  try {
    const response = await fetch(`${METRO_URL}/status`, { signal: AbortSignal.timeout(3_000) });
    return response.ok && (await response.text()).includes('packager-status:running');
  } catch {
    return false;
  }
}

async function waitFor(label, operation, timeoutMs, intervalMs = 1_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await operation();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`${label} 대기 시간이 초과되었습니다.${lastError instanceof Error ? ` ${lastError.message}` : ''}`);
}

function loadState() {
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return { processes: {} };
  }
}

function saveState(state) {
  writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}

export function parseLinuxProcessStartTime(stat) {
  const commandEnd = stat.lastIndexOf(')');
  if (commandEnd < 0) return null;
  const fieldsFromState = stat.slice(commandEnd + 1).trim().split(/\s+/);
  const startTime = fieldsFromState[19];
  return /^\d+$/.test(startTime ?? '') ? startTime : null;
}

function readProcessStartTime(pid) {
  try {
    return parseLinuxProcessStartTime(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch {
    return null;
  }
}

function processEntryIsAlive(entry) {
  const pid = entry?.pid;
  if (!Number.isInteger(pid) || pid <= 1 || typeof entry?.startTime !== 'string') return false;
  try {
    process.kill(pid, 0);
    return readProcessStartTime(pid) === entry.startTime;
  } catch {
    return false;
  }
}

function startDetached(name, args, logName, env = {}) {
  mkdirSync(LOG_DIRECTORY, { recursive: true });
  const logPath = path.join(LOG_DIRECTORY, logName);
  const descriptor = openSync(logPath, 'a', 0o600);
  const child = spawn('pnpm', args, {
    cwd: REPOSITORY_ROOT,
    detached: true,
    stdio: ['ignore', descriptor, descriptor],
    env: { ...process.env, ...env },
  });
  child.unref();
  closeSync(descriptor);
  const state = loadState();
  state.processes[name] = {
    pid: child.pid,
    startTime: readProcessStartTime(child.pid),
    logPath,
    startedAt: new Date().toISOString(),
  };
  saveState(state);
  return child.pid;
}

function ensureTools() {
  const checks = [
    ['pnpm', commandAvailable('pnpm')],
    ['Docker', commandAvailable('docker')],
    ['Docker Compose', commandAvailable('docker', ['compose', 'version'])],
    ['Docker daemon', commandAvailable('docker', ['info'])],
    ['adb', commandAvailable('adb', ['version'])],
    ['Android emulator', commandAvailable('emulator', ['-version'])],
    ['Java', commandAvailable('java', ['-version'])],
  ];
  const missing = checks.filter(([, ok]) => !ok).map(([name]) => name);
  if (missing.length > 0) throw new Error(`필수 도구를 사용할 수 없습니다: ${missing.join(', ')}`);
  console.log(`✓ 개발 도구: ${checks.map(([name]) => name).join(', ')}`);
}

function checkMobileEnvironment() {
  if (!existsSync(MOBILE_ENV_FILE)) throw new Error('apps/mobile/.env.local 파일이 없습니다. .env.example을 참고해 생성하세요.');
  const result = validateMobileEnvironment(parseEnvText(readFileSync(MOBILE_ENV_FILE, 'utf8')));
  if (!result.ok) {
    const details = [];
    if (result.missing.length > 0) details.push(`누락 또는 자리표시자: ${result.missing.join(', ')}`);
    if (!result.routingUrlValid) details.push('EXPO_PUBLIC_ROUTING_API_URL 형식 오류');
    if (!result.supabaseUrlValid) details.push('EXPO_PUBLIC_SUPABASE_URL 형식 오류');
    throw new Error(`모바일 환경 설정이 올바르지 않습니다. ${details.join('; ')}`);
  }
  console.log('✓ 모바일 환경 변수: 필수 공개 설정 존재 및 형식 정상');
}

async function ensureAndroidDevice() {
  const current = parseAdbDevices(command('adb', ['devices']));
  const ready = current.find((device) => device.state === 'device');
  if (ready) {
    console.log(`✓ Android 기기: ${ready.serial}`);
    return ready.serial;
  }
  const blocked = current.find((device) => device.state !== 'device');
  if (blocked) throw new Error(`Android 기기 ${blocked.serial} 상태가 ${blocked.state}입니다.`);

  const avds = command('emulator', ['-list-avds']).split(/\r?\n/).filter(Boolean);
  if (!avds.includes(DEFAULT_AVD)) throw new Error(`AVD ${DEFAULT_AVD}가 없습니다. 사용 가능: ${avds.join(', ') || '없음'}`);
  mkdirSync(LOG_DIRECTORY, { recursive: true });
  const descriptor = openSync(path.join(LOG_DIRECTORY, 'emulator.log'), 'a', 0o600);
  const child = spawn('emulator', ['-avd', DEFAULT_AVD, '-netdelay', 'none', '-netspeed', 'full'], {
    cwd: REPOSITORY_ROOT,
    detached: true,
    stdio: ['ignore', descriptor, descriptor],
  });
  child.unref();
  closeSync(descriptor);
  const serial = await waitFor('Android 에뮬레이터', async () => {
    const device = parseAdbDevices(command('adb', ['devices'])).find((entry) => entry.state === 'device');
    if (!device) return null;
    const completed = command('adb', ['-s', device.serial, 'shell', 'getprop', 'sys.boot_completed']).trim();
    return completed === '1' ? device.serial : null;
  }, 120_000, 2_000);
  console.log(`✓ Android 에뮬레이터 부팅: ${serial}`);
  return serial;
}

async function ensureValhalla() {
  if (await isReachable(`${VALHALLA_URL}/status`)) {
    console.log('✓ Valhalla: 기존 서버 healthy');
    return;
  }
  for (const file of ['valhalla_tiles.tar', 'valhalla.json']) {
    if (!existsSync(path.join(VALHALLA_DATA, file))) {
      throw new Error(`Valhalla 그래프 파일 ${file}이 없습니다. 자동 재빌드는 하지 않습니다. pnpm valhalla:check를 실행하세요.`);
    }
  }
  command('docker', ['compose', '-f', VALHALLA_COMPOSE, 'up', '-d'], { timeout: 120_000 });
  await waitFor('Valhalla', () => isReachable(`${VALHALLA_URL}/status`), 90_000, 2_000);
  console.log('✓ Valhalla: 기존 그래프로 시작 및 healthy');
}

async function ensureGateway() {
  if (await isReachable(`${GATEWAY_URL}/health`, validateGatewayHealth)) {
    console.log('✓ 라우팅 게이트웨이: 기존 서버 healthy');
    return;
  }
  const state = loadState();
  if (!processEntryIsAlive(state.processes.gateway)) {
    startDetached('gateway', ['--filter', '@veloway/routing-gateway', 'dev:valhalla'], 'gateway.log');
  }
  await waitFor('라우팅 게이트웨이', async () => {
    try {
      return validateGatewayHealth(await requestJson(`${GATEWAY_URL}/health`));
    } catch {
      return null;
    }
  }, 30_000);
  console.log('✓ 라우팅 게이트웨이: Valhalla 공급자로 시작 및 healthy');
}

async function runGatewayCanary() {
  const payload = await requestJson(`${GATEWAY_URL}/v1/routes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      waypoints: [
        { latitude: 37.5258, longitude: 126.9243 },
        { latitude: 37.512, longitude: 127.0051 },
      ],
      preset: 'balanced',
      alternatives: 3,
    }),
  }, 30_000);
  const result = validateGatewayCanary(payload);
  console.log(`✓ 실제 경로 canary: ${result.candidateCount}개 후보, ${(result.distanceMeters / 1000).toFixed(1)}km, ${result.graphVersion}`);
}

async function portIsOpen(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const finish = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(800);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function configureAdbReverse(serial, includeSupabase) {
  for (const port of [8081, 4100, ...(includeSupabase ? [54321] : [])]) {
    command('adb', ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`]);
  }
  console.log(`✓ adb reverse: 8081, 4100${includeSupabase ? ', 54321' : ''}`);
}

async function runDeterministicChecks() {
  console.log('RideKorea 결정적 검사 시작');
  command('pnpm', ['typecheck'], { stdio: 'inherit' });
  command('pnpm', ['test'], { stdio: 'inherit' });
  console.log('✓ 타입 검사와 단위·통합 테스트');
}

export async function runAppCheck({ runTests = true } = {}) {
  if (runTests) await runDeterministicChecks();
  ensureTools();
  checkMobileEnvironment();
  const serial = await ensureAndroidDevice();
  await ensureValhalla();
  await ensureGateway();
  await runGatewayCanary();
  configureAdbReverse(serial, await portIsOpen(54321));
  return serial;
}

async function ensureMetro() {
  if (await metroIsReachable()) {
    console.log('✓ Metro: 기존 개발 서버 사용');
    return;
  }
  const state = loadState();
  if (!processEntryIsAlive(state.processes.metro)) {
    startDetached('metro', ['--filter', '@veloway/mobile', 'dev'], 'metro.log');
  }
  await waitFor('Metro', metroIsReachable, 60_000);
  console.log('✓ Metro: 개발 서버 시작');
}

export async function runAppDev() {
  const serial = await runAppCheck();
  command('pnpm', ['review:claude:changed'], { stdio: 'inherit', timeout: 15 * 60_000 });
  await ensureMetro();
  configureAdbReverse(serial, await portIsOpen(54321));
  const installed = command('adb', ['-s', serial, 'shell', 'pm', 'path', MOBILE_PACKAGE_ID]).trim();
  if (!installed.startsWith('package:')) {
    throw new Error('RideKorea 개발 빌드가 설치되지 않았습니다. pnpm app:android:rebuild를 실행하세요.');
  }
  command('adb', ['-s', serial, 'shell', 'monkey', '-p', MOBILE_PACKAGE_ID, '-c', 'android.intent.category.LAUNCHER', '1']);
  console.log('✓ RideKorea 실행 완료');
  console.log(`로그: ${path.relative(REPOSITORY_ROOT, LOG_DIRECTORY)}`);
}

function describeProcess(entry) {
  return processEntryIsAlive(entry) ? `running (PID ${entry.pid})` : 'not owned/running';
}

export async function showStatus() {
  const state = loadState();
  const devices = commandAvailable('adb', ['version']) ? parseAdbDevices(command('adb', ['devices'])) : [];
  console.log(`Android: ${devices.map((device) => `${device.serial}:${device.state}`).join(', ') || '연결 없음'}`);
  console.log(`Metro: ${(await metroIsReachable()) ? 'healthy' : 'down'}; ${describeProcess(state.processes.metro)}`);
  console.log(`Gateway: ${(await isReachable(`${GATEWAY_URL}/health`, validateGatewayHealth)) ? 'healthy' : 'down'}; ${describeProcess(state.processes.gateway)}`);
  console.log(`Valhalla: ${(await isReachable(`${VALHALLA_URL}/status`)) ? 'healthy' : 'down'}`);
  if (devices.some((device) => device.state === 'device')) {
    console.log(command('adb', ['reverse', '--list']).trim() || 'adb reverse: 없음');
  }
}

export function stopOwnedProcesses() {
  const state = loadState();
  const remaining = {};
  for (const [name, entry] of Object.entries(state.processes ?? {})) {
    if (!processEntryIsAlive(entry)) {
      if (entry?.pid) {
        console.warn(`! ${name}: 저장된 프로세스 소유권을 확인할 수 없어 종료하지 않았습니다 (PID ${entry.pid}, 로그 ${entry.logPath ?? '알 수 없음'}).`);
        remaining[name] = entry;
      }
      continue;
    }
    try {
      process.kill(-entry.pid, 'SIGTERM');
      console.log(`✓ ${name} 종료 요청 (PID ${entry.pid})`);
    } catch (error) {
      console.warn(`! ${name} 종료 실패: ${error instanceof Error ? error.message : 'unknown'}`);
      remaining[name] = entry;
    }
  }
  if (Object.keys(remaining).length > 0) saveState({ ...state, processes: remaining });
  else rmSync(STATE_FILE, { force: true });
  console.log('Valhalla 컨테이너와 그래프는 다음 실행을 위해 유지했습니다.');
}

async function main() {
  const action = process.argv[2] ?? 'check';
  if (action === 'check') return runAppCheck();
  if (action === 'dev') return runAppDev();
  if (action === 'status') return showStatus();
  if (action === 'stop') return stopOwnedProcesses();
  throw new Error(`알 수 없는 app runtime 명령: ${action}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
    console.error('상태 확인: pnpm app:status');
    process.exitCode = 1;
  });
}
