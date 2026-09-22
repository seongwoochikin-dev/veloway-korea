import { createClient } from 'npm:@supabase/supabase-js@2.112.3';

// Hosted runtimes expose named key dictionaries; the local CLI can still use
// legacy keys. Server keys stay inside this function's environment.
function defaultKey(dictionaryName: string, legacyName: string): string | undefined {
  const dictionary = Deno.env.get(dictionaryName);
  if (!dictionary) return Deno.env.get(legacyName);
  try {
    const key = JSON.parse(dictionary)?.default;
    return typeof key === 'string' && key.length > 0 ? key : undefined;
  } catch {
    return undefined;
  }
}

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return Response.json({ message: 'Authentication required' }, { status: 401 });

  const url = Deno.env.get('SUPABASE_URL');
  const publishableKey = defaultKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');
  const secretKey = defaultKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !publishableKey || !secretKey) {
    return Response.json({ message: 'Function is not configured' }, { status: 500 });
  }

  try {
    const sessionClient = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    // Validate with Auth before using the admin client. Never accept a user ID
    // from the request body or trust a locally decoded JWT.
    const { data, error } = await sessionClient.auth.getUser(token);
    if (error || !data.user) return Response.json({ message: 'Invalid session' }, { status: 401 });

    const admin = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
    // This server client has no stored session; pass the JWT explicitly so all
    // refresh sessions are revoked before deleting the authenticated account.
    const signOut = await admin.auth.admin.signOut(token, 'global');
    if (signOut.error) return Response.json({ message: 'Could not revoke sessions' }, { status: 503 });

    const deletion = await admin.auth.admin.deleteUser(data.user.id, false);
    if (deletion.error) return Response.json({ message: 'Could not delete account' }, { status: 503 });
    return new Response(null, { status: 204 });
  } catch {
    return Response.json({ message: 'Account deletion is temporarily unavailable' }, { status: 503 });
  }
});
