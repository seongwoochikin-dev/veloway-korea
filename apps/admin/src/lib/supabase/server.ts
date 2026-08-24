import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

export const isConfigured = () =>
  Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

export async function createSupabaseServerClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://placeholder.invalid',
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? 'placeholder',
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Server Components cannot write cookies. The OAuth callback and proxy refresh them.
          }
        },
      },
    },
  );
}

export async function requireAdmin() {
  if (!isConfigured()) return { configured: false as const, client: null, claims: null };
  const client = await createSupabaseServerClient();
  const { data, error } = await client.auth.getClaims();
  const role = data?.claims?.app_metadata && typeof data.claims.app_metadata === 'object'
    ? (data.claims.app_metadata as { role?: string }).role
    : undefined;
  return { configured: true as const, client, claims: error ? null : data?.claims, isAdmin: role === 'admin' };
}
