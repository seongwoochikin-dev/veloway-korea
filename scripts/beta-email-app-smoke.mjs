// End-to-end verification against local Auth + Mailpit using the installed app.
// Real Gmail delivery is checked separately with the user's chosen address.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { parseSupabaseStatus } from './e2e-seed.mjs';
import { parseEnvText, REPOSITORY_ROOT } from './app-runtime.mjs';
import { deleteLocalTestMail, readLocalAuthCallback } from './local-auth-mail.mjs';

const status = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'env'], { encoding: 'utf8', cwd: REPOSITORY_ROOT });
assert.equal(status.status, 0, 'Start local Supabase first');
const config = parseSupabaseStatus(status.stdout);
const statusEnv = parseEnvText(status.stdout);
const mobile = parseEnvText(readFileSync(`${REPOSITORY_ROOT}/apps/mobile/.env.local`, 'utf8'));
const localHosts = ['localhost', '127.0.0.1', '[::1]'];
assert(localHosts.includes(new URL(config.apiUrl).hostname), 'Local Auth only');
const mobileUrl = new URL(mobile.EXPO_PUBLIC_SUPABASE_URL);
assert([...localHosts, '10.0.2.2'].includes(mobileUrl.hostname) && mobileUrl.port === new URL(config.apiUrl).port, 'Mobile must target local Auth');
const inboxUrl = statusEnv.MAILPIT_URL || statusEnv.INBUCKET_URL;
assert(inboxUrl && localHosts.includes(new URL(inboxUrl).hostname), 'Local Mailpit required');
const appId = 'kr.co.ridekr.app';
const email = `beta-${randomUUID().slice(0, 13)}@example.test`;
const routeName = `Beta ${randomUUID().slice(0, 8)}`;
const artifactDir = `${REPOSITORY_ROOT}/.artifacts/maestro/email-sign-in`;
mkdirSync(artifactDir, { recursive: true });
const consumedMessages = new Set();
const communityOnly = process.argv.includes('--community-only');

async function api(path, { method = 'GET', body, admin = false, token } = {}) {
  const response = await fetch(`${config.apiUrl}${path}`, {
    method, signal: AbortSignal.timeout(15_000),
    headers: { apikey: admin ? config.secretKey : config.publishableKey,
      ...(admin || token ? { authorization: `Bearer ${admin ? config.secretKey : token}` } : {}), 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new Error(`Local API ${path.split('?')[0]}: HTTP ${response.status}`);
  return response.json().catch(() => null);
}

function runFlow(name) {
  const result = spawnSync('maestro', ['test', '--no-ansi', '--format', 'JUNIT',
    '--output', `${artifactDir}/${name}.xml`, '--test-output-dir', `${artifactDir}/run`,
    '-e', `APP_ID=${appId}`, '-e', `TEST_EMAIL=${email}`, '-e', `TEST_ROUTE_NAME=${routeName}`,
    `.maestro/${name}.yml`], {
    cwd: REPOSITORY_ROOT, encoding: 'utf8', timeout: 300_000,
    env: { ...process.env, MAESTRO_CLI_NO_ANALYTICS: '1', MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true' },
  });
  if (result.error || result.status !== 0) throw new Error(`Maestro ${name} failed; inspect ${artifactDir}/run`);
  console.log(`PASS ${name}`);
}

async function openLatestLink({ coldStart = false } = {}) {
  // Inspect only the challenge method, never the verifier/code/token.
  const challenge = spawnSync('pnpm', ['exec', 'supabase', 'db', 'query', '--local', '-o', 'json',
    `select f.code_challenge_method from auth.flow_state f join auth.users u on u.id=f.user_id where u.email='${email}' order by f.created_at desc limit 1;`],
  { cwd: REPOSITORY_ROOT, encoding: 'utf8', timeout: 15_000 });
  assert.equal(challenge.status, 0, 'Read local PKCE method');
  assert.equal(JSON.parse(challenge.stdout).rows[0]?.code_challenge_method, 's256', 'Native PKCE must use S256');
  const callback = await readLocalAuthCallback({ inboxUrl, apiUrl: config.apiUrl, email, consumedMessages });
  if (coldStart) assert.equal(spawnSync('adb', ['shell', 'am', 'force-stop', appId], { stdio: 'ignore' }).status, 0);
  // Do not print or persist the one-time link in command output or fixtures.
  assert.equal(spawnSync('adb', ['shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', callback.href, appId], { stdio: 'ignore' }).status, 0);
  console.log(`PASS local email received and PKCE callback opened (${coldStart ? 'cold start' : 'warm app'})`);
}

async function testUser() {
  const result = await api('/auth/v1/admin/users?per_page=1000', { admin: true });
  return result.users.find((user) => user.email === email);
}

async function fixtureSession(userId) {
  const password = `Local-fixture-${randomUUID()}!`;
  if (userId) {
    await api(`/auth/v1/admin/users/${userId}`, { method: 'PUT', admin: true, body: { password } });
  } else {
    await api('/auth/v1/admin/users', { method: 'POST', admin: true, body: { email, password, email_confirm: true } });
  }
  return api('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
}

async function prepareRemainingFixture() {
  const session = await fixtureSession();
  try {
    await api('/rest/v1/rpc/save_route', { method: 'POST', token: session.access_token, body: { payload: {
      name: routeName, description: '', difficulty: 'easy', visibility: 'private', preset: 'balanced', tags: [],
      geometry: { type: 'LineString', coordinates: [[126.97, 37.56], [127.04, 37.54]] },
      waypoints: [{ latitude: 37.56, longitude: 126.97 }, { latitude: 37.54, longitude: 127.04 }],
      stats: { distanceMeters: 10000, durationSeconds: 2400, ascentMeters: 120, pavedRatio: 0.9,
        cyclewayRatio: 0.7, safetyScore: 82, dataConfidence: 'high', warnings: [], graphVersion: 'local-test' },
    } } });
  } finally {
    await api('/auth/v1/logout?scope=local', { method: 'POST', token: session.access_token });
  }
  console.log('Prepared local fixture; previously passed warm login and native course-save flow skipped');
}

try {
  assert.equal(spawnSync('adb', ['get-state'], { stdio: 'ignore' }).status, 0, 'Android device required');
  let firstSentAt = 0;
  if (communityOnly) {
    await prepareRemainingFixture();
  } else {
    runFlow('email-sign-in-request');
    firstSentAt = Date.now();
    await openLatestLink();
    runFlow('email-sign-in-session');
  }
  const user = await testUser();
  assert(user?.email_confirmed_at, 'Email was not confirmed through the link');
  const fixtureAuth = await fixtureSession(user.id);
  const routes = await api(`/rest/v1/routes?owner_id=eq.${user.id}&select=id,name,visibility,route_waypoints(position),route_stats(distance_meters)`, { token: fixtureAuth.access_token });
  const route = routes.find((entry) => entry.name === routeName);
  assert(route, 'The saved course must have exactly the entered name');
  assert.equal(route?.visibility, 'private');
  assert.equal(route.route_waypoints.length, 2);
  assert(route.route_stats.distance_meters > 0);
  assert.equal((await api(`/rest/v1/routes?id=eq.${route.id}&select=id`)).length, 0);
  console.log(`PASS ${communityOnly ? 'fixture' : 'app-created'} private route, waypoints, statistics and anonymous isolation`);
  // Make only this run's local route a fixture for public community interactions.
  // This setup is not evidence of the app's publishing UI.
  try {
    // Use the actual owner's permissions, including existing moderation triggers.
    await api(`/rest/v1/routes?id=eq.${route.id}`, { method: 'PATCH', token: fixtureAuth.access_token, body: { visibility: 'public' } });
  } finally {
    await api('/auth/v1/logout?scope=local', { method: 'POST', token: fixtureAuth.access_token });
  }
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, 61_000 - (Date.now() - firstSentAt))));
  runFlow('email-sign-in-request');
  await openLatestLink({ coldStart: true });
  runFlow('community-session');
  runFlow('email-sign-in-verify-saved');
  const verification = await fixtureSession(user.id);
  const token = verification.access_token;
  assert.equal((await api(`/rest/v1/likes?user_id=eq.${user.id}&route_id=eq.${route.id}&select=route_id`, { token })).length, 1);
  assert.equal((await api(`/rest/v1/bookmarks?user_id=eq.${user.id}&route_id=eq.${route.id}&select=route_id`, { token })).length, 0);
  assert.equal((await api(`/rest/v1/reports?reporter_id=eq.${user.id}&route_id=eq.${route.id}&select=reason`, { token }))[0]?.reason, 'dangerous_route');
  const clones = await api(`/rest/v1/routes?owner_id=eq.${user.id}&source_route_id=eq.${route.id}&select=visibility`, { token });
  assert.equal(clones.length, 1);
  assert.equal(clones[0]?.visibility, 'private');
  await api('/auth/v1/logout?scope=local', { method: 'POST', token });
  console.log('PASS native community interactions persisted: like, removed bookmark, private clone and report');
  runFlow('auth-invalid-link');
} finally {
  try { runFlow('email-sign-in-cleanup'); }
  catch { console.warn('App cleanup did not finish; local account cleanup will still run.'); }
  const user = await testUser();
  if (user) await api(`/auth/v1/admin/users/${user.id}`, { method: 'DELETE', admin: true });
  await deleteLocalTestMail(inboxUrl, email);
  console.log('Temporary local email account and messages cleaned up');
}
