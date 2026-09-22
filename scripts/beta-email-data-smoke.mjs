// Real local Auth + Mailpit + Data API. Does not prove native deep-link delivery.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { parseSupabaseStatus } from './e2e-seed.mjs';
import { parseEnvText, REPOSITORY_ROOT } from './app-runtime.mjs';
import { deleteLocalTestMail, readLocalAuthCallback } from './local-auth-mail.mjs';

const requireMobile = createRequire(`${REPOSITORY_ROOT}/apps/mobile/package.json`);
const { createClient } = requireMobile('@supabase/supabase-js');
const status = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'env'], { cwd: REPOSITORY_ROOT, encoding: 'utf8' });
assert.equal(status.status, 0, 'Start local Supabase first');
const config = parseSupabaseStatus(status.stdout);
const statusEnv = parseEnvText(status.stdout);
const inboxUrl = statusEnv.MAILPIT_URL || statusEnv.INBUCKET_URL;
const localHosts = ['localhost', '127.0.0.1', '[::1]'];
assert(localHosts.includes(new URL(config.apiUrl).hostname), 'Local Auth only');
assert(inboxUrl && localHosts.includes(new URL(inboxUrl).hostname), 'Local mailbox only');
const email = `beta-email-data-${randomUUID()}@example.test`;
const consumedMessages = new Set();
const values = new Map();
const storage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => { values.set(key, value); },
  removeItem: (key) => { values.delete(key); },
};
const client = () => createClient(config.apiUrl, config.publishableKey, {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storage },
});
const admin = createClient(config.apiUrl, config.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
function checked(result, context) {
  if (result.error) throw new Error(`${context}: ${result.error.code ?? result.error.status ?? 'failed'}`);
  return result.data;
}
async function receiveCode() {
  const callback = await readLocalAuthCallback({ inboxUrl, apiUrl: config.apiUrl, email, consumedMessages });
  return callback.searchParams.get('code');
}
async function send(client) {
  checked(await client.auth.signInWithOtp({ email, options: { emailRedirectTo: 'veloway://auth/callback', shouldCreateUser: true } }), 'Send email');
}

try {
  let auth = client();
  await send(auth);
  const firstSentAt = Date.now();
  const code = await receiveCode();
  const wrongDevice = createClient(config.apiUrl, config.publishableKey, { auth: { flowType: 'pkce', persistSession: false, autoRefreshToken: false } });
  assert((await wrongDevice.auth.exchangeCodeForSession(code)).error, 'A different device must not redeem the link');
  const login = checked(await auth.auth.exchangeCodeForSession(code), 'Exchange email code');
  assert(login.user?.email_confirmed_at);
  assert.equal(login.user.email, email);
  const ownerId = login.user.id;
  const profile = checked(await auth.from('profiles').select('id').eq('id', ownerId).single(), 'Profile created');
  assert.equal(profile.id, ownerId);
  console.log('PASS normal email signup, local delivery, PKCE verification, wrong-device rejection and profile');

  const name = `Email persistence ${randomUUID().slice(0, 8)}`;
  const routeId = checked(await auth.rpc('save_route', { payload: {
    name, description: '', difficulty: 'easy', visibility: 'private', preset: 'balanced', tags: [],
    geometry: { type: 'LineString', coordinates: [[126.97, 37.56], [127.04, 37.54]] },
    waypoints: [{ latitude: 37.56, longitude: 126.97 }, { latitude: 37.54, longitude: 127.04 }],
    stats: { distanceMeters: 10000, durationSeconds: 2400, ascentMeters: 120, pavedRatio: 0.9, cyclewayRatio: 0.7,
      safetyScore: 82, dataConfidence: 'high', warnings: [], graphVersion: 'local-test' },
  } }), 'Save route');
  auth = client();
  const restored = checked(await auth.auth.getSession(), 'Restore session');
  assert.equal(restored.session?.user.id, ownerId);
  assert.equal(checked(await auth.from('my_routes').select('id').eq('id', routeId).single(), 'Read saved route').id, routeId);
  const refreshToken = restored.session.refresh_token;
  checked(await auth.auth.signOut({ scope: 'global' }), 'Sign out');
  assert.equal(checked(await client().auth.getSession(), 'Cleared session').session, null);
  assert((await wrongDevice.auth.refreshSession({ refresh_token: refreshToken })).error, 'Signed-out session must not refresh');
  console.log('PASS private route save, persisted session restoration, logout and session revocation');

  const wait = Math.max(0, 61_000 - (Date.now() - firstSentAt));
  if (wait) console.log('Waiting for the normal email resend cooldown');
  await new Promise((resolve) => setTimeout(resolve, wait));
  auth = client();
  await send(auth);
  // A fresh client uses the stored verifier, as on an app restart.
  auth = client();
  const relogin = checked(await auth.auth.exchangeCodeForSession(await receiveCode()), 'Sign in again');
  assert.equal(relogin.user?.id, ownerId);
  const route = checked(await auth.from('routes').select('name,visibility,route_waypoints(position),route_stats(distance_meters)').eq('id', routeId).single(), 'Read saved details');
  assert.equal(route.name, name);
  assert.equal(route.visibility, 'private');
  assert.equal(route.route_waypoints.length, 2);
  assert.equal(route.route_stats.distance_meters, 10000);
  checked(await auth.auth.signOut(), 'Final sign out');
  assert.equal(checked(await auth.from('routes').select('id').eq('id', routeId), 'Anonymous isolation').length, 0);
  console.log('PASS new email sign-in restores the same account, route, waypoints and statistics; anonymous access denied');
} finally {
  // Exact random address match; never modify pre-existing local or operating users.
  const users = checked(await admin.auth.admin.listUsers({ perPage: 1000 }), 'Find temporary user').users;
  const user = users.find((entry) => entry.email === email);
  if (user) checked(await admin.auth.admin.deleteUser(user.id), 'Delete temporary user');
  await deleteLocalTestMail(inboxUrl, email);
  values.clear();
  console.log('Temporary local email account and messages cleaned up');
}
