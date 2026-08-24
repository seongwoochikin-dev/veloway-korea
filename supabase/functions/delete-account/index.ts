import { createClient } from 'npm:@supabase/supabase-js@2.112.3';

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const authorization = request.headers.get('authorization');
  if (!authorization) return Response.json({ message: 'Authentication required' }, { status: 401 });

  const url = Deno.env.get('SUPABASE_URL');
  const publishableKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
  const secretKey = Deno.env.get('SUPABASE_SECRET_KEY');
  if (!url || !publishableKey || !secretKey) {
    return Response.json({ message: 'Function is not configured' }, { status: 500 });
  }

  const sessionClient = createClient(url, publishableKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await sessionClient.auth.getUser();
  if (error || !data.user) return Response.json({ message: 'Invalid session' }, { status: 401 });

  const signOut = await sessionClient.auth.signOut({ scope: 'global' });
  if (signOut.error) return Response.json({ message: 'Could not revoke sessions' }, { status: 503 });

  const admin = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const deletion = await admin.auth.admin.deleteUser(data.user.id, false);
  if (deletion.error) return Response.json({ message: 'Could not delete account' }, { status: 503 });
  return new Response(null, { status: 204 });
});
