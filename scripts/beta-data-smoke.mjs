// Local-only Auth + Data API verification. Credentials remain in memory.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parseSupabaseStatus } from './e2e-seed.mjs';

const status = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'env'], { encoding: 'utf8' });
if (status.status !== 0) throw new Error('Local Supabase status unavailable');
const config = parseSupabaseStatus(status.stdout);
assert(['localhost', '127.0.0.1', '[::1]'].includes(new URL(config.apiUrl).hostname), 'Local DB only');
const createdUsers = [];
const verifyDeletion = process.argv.includes('--with-account-deletion');

async function request(path, { admin = false, token, method = 'GET', body, expectedStatuses } = {}) {
  const response = await fetch(`${config.apiUrl}${path}`, {
    method,
    signal: AbortSignal.timeout(15_000),
    headers: {
      apikey: admin ? config.secretKey : config.publishableKey,
      ...(admin || token ? { authorization: `Bearer ${admin ? config.secretKey : token}` } : {}),
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (expectedStatuses ? !expectedStatuses.includes(response.status) : !response.ok) {
    throw new Error(`${method} ${path.split('?')[0]}: HTTP ${response.status}`);
  }
  return response.json().catch(() => null);
}

async function createUser() {
  const email = `beta-check-${randomUUID()}@example.test`;
  const password = `Local-test-${randomUUID()}!`;
  const user = await request('/auth/v1/admin/users', {
    admin: true, method: 'POST', body: { email, password, email_confirm: true },
  });
  assert(user.id);
  createdUsers.push(user.id);
  return { id: user.id, email, password };
}

async function login(user) {
  const session = await request('/auth/v1/token?grant_type=password', {
    method: 'POST', body: { email: user.email, password: user.password },
  });
  assert(session.access_token);
  assert.equal(session.user.id, user.id);
  return session.access_token;
}

try {
  const owner = await createUser();
  const reader = await createUser();
  const ownerToken = await login(owner);
  const readerToken = await login(reader);
  const profile = await request(`/rest/v1/profiles?id=eq.${owner.id}&select=id`, { token: ownerToken });
  assert.equal(profile[0]?.id, owner.id);
  console.log('PASS profile creation and password login (local, email bypassed for test setup)');

  const routeId = await request('/rest/v1/rpc/save_route', {
    token: ownerToken, method: 'POST', body: { payload: {
      name: `Beta data check ${randomUUID()}`, description: 'Temporary local verification',
      difficulty: 'easy', visibility: 'private', preset: 'balanced', tags: [],
      geometry: { type: 'LineString', coordinates: [[126.97, 37.56], [127.04, 37.54]] },
      waypoints: [{ latitude: 37.56, longitude: 126.97 }, { latitude: 37.54, longitude: 127.04 }],
      stats: { distanceMeters: 10000, durationSeconds: 2400, ascentMeters: 120,
        pavedRatio: 0.9, cyclewayRatio: 0.7, safetyScore: 82,
        dataConfidence: 'high', warnings: [], graphVersion: 'local-test' },
    } },
  });
  assert.equal(typeof routeId, 'string');
  await request('/auth/v1/logout?scope=local', { method: 'POST', token: ownerToken });
  const freshToken = await login(owner);
  const routePath = `/rest/v1/my_routes?id=eq.${routeId}&select=id`;
  assert.equal((await request(routePath, { token: freshToken }))[0]?.id, routeId);
  const details = await request(`/rest/v1/routes?id=eq.${routeId}&select=owner_id,route_waypoints(position),route_stats(distance_meters)`, { token: freshToken });
  assert.equal(details[0]?.owner_id, owner.id);
  assert.equal(details[0]?.route_waypoints.length, 2);
  assert.equal(details[0]?.route_stats?.distance_meters, 10000);
  assert.equal((await request(routePath, { token: readerToken })).length, 0);
  assert.equal((await request(`/rest/v1/routes?id=eq.${routeId}&select=id`, { token: readerToken })).length, 0);
  console.log('PASS save, logout, new login, persisted route, other-user isolation');

  await request(`/rest/v1/routes?id=eq.${routeId}`, {
    method: 'PATCH', token: freshToken, body: { visibility: 'public' },
  });
  assert.equal((await request(`/rest/v1/community_routes?id=eq.${routeId}&select=id`, { token: readerToken }))[0]?.id, routeId);
  assert.equal(await request('/rest/v1/rpc/toggle_bookmark', {
    method: 'POST', token: readerToken, body: { target_route_id: routeId },
  }), true);
  assert.equal((await request(`/rest/v1/saved_routes?id=eq.${routeId}&select=id`, { token: readerToken }))[0]?.id, routeId);
  await request('/auth/v1/logout?scope=local', { method: 'POST', token: readerToken });
  const freshReaderToken = await login(reader);
  assert.equal((await request(`/rest/v1/saved_routes?id=eq.${routeId}&select=id`, { token: freshReaderToken }))[0]?.id, routeId);
  console.log('PASS public feed and bookmark persistence after reader logs in again');

  for (const expected of [true, false]) {
    assert.equal(await request('/rest/v1/rpc/toggle_like', {
      method: 'POST', token: freshReaderToken, body: { target_route_id: routeId },
    }), expected);
    const feed = await request(`/rest/v1/community_routes?id=eq.${routeId}&select=like_count`, { token: freshReaderToken });
    assert.equal(feed[0]?.like_count, expected ? 1 : 0);
  }
  const clonedId = await request('/rest/v1/rpc/clone_route', {
    method: 'POST', token: freshReaderToken, body: { source_id: routeId },
  });
  const clone = await request(`/rest/v1/routes?id=eq.${clonedId}&select=owner_id,visibility,route_waypoints(position),route_stats(distance_meters)`, { token: freshReaderToken });
  assert.equal(clone[0]?.owner_id, reader.id);
  assert.equal(clone[0]?.visibility, 'private');
  assert.equal(clone[0]?.route_waypoints.length, 2);
  assert.equal(clone[0]?.route_stats?.distance_meters, 10000);
  assert.equal((await request(`/rest/v1/routes?id=eq.${clonedId}&select=id`, { token: freshToken })).length, 0);
  await request(`/rest/v1/routes?id=eq.${routeId}`, {
    method: 'PATCH', token: freshReaderToken, body: { name: 'Unauthorized change' },
  });
  const original = await request(`/rest/v1/routes?id=eq.${routeId}&select=name`, { token: freshToken });
  assert.notEqual(original[0]?.name, 'Unauthorized change');
  const reportBody = { target_route_id: routeId, report_reason: 'Temporary local verification' };
  const reportId = await request('/rest/v1/rpc/report_route', { method: 'POST', token: freshReaderToken, body: reportBody });
  assert.equal(await request('/rest/v1/rpc/report_route', { method: 'POST', token: freshReaderToken, body: reportBody }), reportId);
  console.log('PASS like counts, private clone contents, write isolation, duplicate report handling');

  if (verifyDeletion) {
    const deletionPath = '/functions/v1/delete-account';
    await request(deletionPath, { method: 'POST', expectedStatuses: [401] });
    await request(deletionPath, { method: 'POST', token: 'invalid-session', expectedStatuses: [401] });
    await request(deletionPath, { token: freshToken, expectedStatuses: [405] });
    // A supplied user ID must never let the caller delete somebody else.
    await request(deletionPath, {
      method: 'POST', token: freshToken, body: { user_id: reader.id }, expectedStatuses: [204],
    });
    createdUsers.splice(createdUsers.indexOf(owner.id), 1);
    await request('/auth/v1/user', { token: freshToken, expectedStatuses: [401, 403] });
    await request('/auth/v1/token?grant_type=password', {
      method: 'POST', body: { email: owner.email, password: owner.password }, expectedStatuses: [400],
    });
    assert.equal((await request(`/rest/v1/routes?id=eq.${routeId}&select=id`, { token: freshReaderToken })).length, 0);
    assert(await login(reader));
    assert.equal((await request(`/rest/v1/routes?id=eq.${clonedId}&select=id`, { token: freshReaderToken }))[0]?.id, clonedId);
    console.log('PASS account deletion endpoint: unauthorized calls rejected, only caller deleted, data cascaded, new login rejected');
  }
} finally {
  const cleanup = await Promise.allSettled(createdUsers.map((id) => request(`/auth/v1/admin/users/${id}`, { admin: true, method: 'DELETE' })));
  if (cleanup.some((result) => result.status === 'rejected')) throw new Error('Temporary local user cleanup failed');
  console.log('Temporary local test users cleaned up');
}
