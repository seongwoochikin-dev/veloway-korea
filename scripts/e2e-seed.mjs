import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnvText, REPOSITORY_ROOT } from './app-runtime.mjs';

export const E2E_EMAIL = 'ridekorea-e2e@example.test';
export const E2E_OWNER_EMAIL = 'ridekorea-e2e-owner@example.test';
export const E2E_PASSWORD = process.env.RIDEKOREA_E2E_PASSWORD ?? `RideKorea-local-${randomUUID()}!`;

export function parseSupabaseStatus(output) {
  const values = parseEnvText(output);
  const apiUrl = values.API_URL;
  const publishableKey = values.PUBLISHABLE_KEY || values.ANON_KEY;
  const secretKey = values.SECRET_KEY || values.SERVICE_ROLE_KEY;
  if (!apiUrl || !publishableKey || !secretKey) {
    throw new Error('Supabase status에서 API_URL, publishable key, secret key를 찾지 못했습니다.');
  }
  return { apiUrl, publishableKey, secretKey };
}

function localSupabaseStatus() {
  const result = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'env'], {
    cwd: REPOSITORY_ROOT,
    encoding: 'utf8',
    maxBuffer: 2 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    throw new Error('로컬 Supabase가 실행 중이 아닙니다. pnpm supabase:start와 pnpm supabase:reset을 먼저 실행하세요.');
  }
  return parseSupabaseStatus(result.stdout);
}

async function adminRequest(config, pathname, options = {}) {
  const response = await fetch(`${config.apiUrl}${pathname}`, {
    ...options,
    headers: {
      apikey: config.secretKey,
      authorization: `Bearer ${config.secretKey}`,
      'content-type': 'application/json',
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

async function ensureUser(config, email, fullName) {
  const list = await adminRequest(config, '/auth/v1/admin/users?per_page=1000');
  if (!list.response.ok) throw new Error(`로컬 E2E 사용자 조회 실패: HTTP ${list.response.status}`);
  const existing = list.body?.users?.find((user) => user.email === email);
  if (existing) {
    const update = await adminRequest(config, `/auth/v1/admin/users/${existing.id}`, {
      method: 'PUT',
      body: JSON.stringify({ password: E2E_PASSWORD, email_confirm: true }),
    });
    if (!update.response.ok) throw new Error(`로컬 E2E 사용자 갱신 실패: HTTP ${update.response.status}`);
    return existing.id;
  }
  const created = await adminRequest(config, '/auth/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify({
      email,
      password: E2E_PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    }),
  });
  if (!created.response.ok || !created.body?.id) {
    throw new Error(`로컬 E2E 사용자 생성 실패: HTTP ${created.response.status}`);
  }
  return created.body.id;
}

async function signIn(config, email) {
  const response = await fetch(`${config.apiUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: config.publishableKey, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: E2E_PASSWORD }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) throw new Error(`로컬 E2E 로그인 준비 실패: HTTP ${response.status}`);
  return body.access_token;
}

async function seedPublicRoute(config, accessToken) {
  const headers = {
    apikey: config.publishableKey,
    authorization: `Bearer ${accessToken}`,
    'content-type': 'application/json',
  };
  const existing = await fetch(`${config.apiUrl}/rest/v1/routes?name=eq.E2E%20%ED%95%9C%EA%B0%95%20%EC%BD%94%EC%8A%A4&select=id`, { headers });
  const existingBody = await existing.json().catch(() => []);
  if (existing.ok && Array.isArray(existingBody) && existingBody.length > 0) return;

  const response = await fetch(`${config.apiUrl}/rest/v1/rpc/save_route`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      payload: {
        name: 'E2E 한강 코스',
        description: '자동 E2E 검증용 로컬 공개 코스',
        difficulty: 'easy',
        visibility: 'public',
        preset: 'balanced',
        tags: ['E2E', '한강'],
        geometry: { type: 'LineString', coordinates: [[126.9243, 37.5258], [127.0051, 37.512]] },
        waypoints: [
          { latitude: 37.5258, longitude: 126.9243 },
          { latitude: 37.512, longitude: 127.0051 },
        ],
        stats: {
          distanceMeters: 10_000,
          durationSeconds: 2_400,
          ascentMeters: 80,
          pavedRatio: 0.95,
          cyclewayRatio: 0.8,
          safetyScore: 88,
          dataConfidence: 'high',
          warnings: [],
          graphVersion: 'e2e-seed',
        },
      },
    }),
  });
  if (!response.ok) throw new Error(`로컬 E2E 코스 생성 실패: HTTP ${response.status}`);
}

export async function seedE2E() {
  const config = localSupabaseStatus();
  const userId = await ensureUser(config, E2E_EMAIL, 'RideKorea E2E 라이더');
  await ensureUser(config, E2E_OWNER_EMAIL, 'RideKorea E2E 코스 작성자');
  const ownerAccessToken = await signIn(config, E2E_OWNER_EMAIL);
  await seedPublicRoute(config, ownerAccessToken);
  return {
    apiUrl: config.apiUrl,
    publishableKey: config.publishableKey,
    email: E2E_EMAIL,
    password: E2E_PASSWORD,
    userId,
  };
}

async function main() {
  const result = await seedE2E();
  console.log(`✓ 로컬 E2E 사용자와 공개 코스 준비 완료: ${result.email}`);
  console.log('서버 키와 세션 토큰은 출력하거나 파일에 저장하지 않았습니다.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`✗ ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  });
}
