import assert from 'node:assert/strict';

// Read only mail addressed to this run's randomly generated local test user.
export async function readLocalAuthCallback({ inboxUrl, apiUrl, email, consumedMessages }) {
  let message;
  for (let attempt = 0; attempt < 20; attempt++) {
    const response = await fetch(`${inboxUrl}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`, { signal: AbortSignal.timeout(5_000) });
    assert(response.ok, 'Local mailbox search failed');
    const inbox = await response.json();
    const item = inbox.messages?.find((entry) => !consumedMessages.has(entry.ID));
    if (item) {
      const detail = await fetch(`${inboxUrl}/api/v1/message/${item.ID}`, { signal: AbortSignal.timeout(5_000) });
      assert(detail.ok, 'Local message unavailable');
      message = await detail.json();
      consumedMessages.add(item.ID);
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert(message?.To?.some((recipient) => recipient.Address === email), 'Test email was not received');
  const links = [...message.HTML.matchAll(/href=["']([^"']+)["']/g)].map((match) => new URL(match[1].replaceAll('&amp;', '&')));
  const verification = links.find((link) => link.origin === new URL(apiUrl).origin && link.pathname === '/auth/v1/verify');
  assert(verification, 'Expected a local Auth verification link');
  const response = await fetch(verification, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  assert.equal(response.status, 303);
  const callback = new URL(response.headers.get('location'));
  assert.equal(callback.protocol, 'veloway:');
  assert.equal(callback.hostname, 'auth');
  assert.equal(callback.pathname, '/callback');
  assert(callback.searchParams.get('code'), 'Expected PKCE authorization code');
  assert(!callback.hash, 'Access tokens must not be placed in the callback URL');
  return callback;
}

export async function deleteLocalTestMail(inboxUrl, email) {
  const response = await fetch(`${inboxUrl}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`, { signal: AbortSignal.timeout(5_000) });
  assert(response.ok, 'Test mail cleanup search failed');
  const inbox = await response.json();
  const ids = inbox.messages?.map((entry) => entry.ID) ?? [];
  if (!ids.length) return;
  const cleanup = await fetch(`${inboxUrl}/api/v1/messages`, {
    method: 'DELETE', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ IDs: ids }), signal: AbortSignal.timeout(5_000),
  });
  assert(cleanup.ok, 'Test mail cleanup failed');
}
