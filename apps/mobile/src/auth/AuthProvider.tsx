import type { Session } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createContext, type PropsWithChildren, useContext, useEffect, useMemo, useState } from 'react';
import { isSupabaseConfigured, secureStoreAdapter, supabase } from '@/lib/supabase';

WebBrowser.maybeCompleteAuthSession();

type AuthContextValue = {
  session: Session | null;
  loading: boolean;
  signIn: (provider: 'google' | 'apple') => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    void supabase.auth.getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => setSession(null))
      .finally(() => setLoading(false));
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    void supabase.rpc('ensure_profile').then(({ error }) => {
      if (error) console.warn('프로필 복구를 완료하지 못했습니다.');
    });
  }, [session?.user.id]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      loading,
      async signIn(provider) {
        if (!isSupabaseConfigured) throw new Error('Supabase 환경 변수가 설정되지 않았습니다.');
        const redirectTo = Linking.createURL('auth/callback');
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider,
          options: { redirectTo, skipBrowserRedirect: true },
        });
        if (error) throw error;
        if (!data.url) throw new Error('로그인 URL을 만들지 못했습니다.');
        const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
        if (result.type !== 'success') return;
        const parsed = Linking.parse(result.url);
        const fragment = new URLSearchParams(result.url.split('#', 2)[1] ?? '');
        const authError = typeof parsed.queryParams?.error_description === 'string'
          ? parsed.queryParams.error_description
          : typeof parsed.queryParams?.error === 'string'
            ? parsed.queryParams.error
            : fragment.get('error_description') ?? fragment.get('error');
        if (authError) throw new Error(authError);
        const code = typeof parsed.queryParams?.code === 'string' ? parsed.queryParams.code : null;
        if (!code) throw new Error('인증 코드를 받지 못했습니다.');
        const exchange = await supabase.auth.exchangeCodeForSession(code);
        if (exchange.error) throw exchange.error;
      },
      async signOut() {
        if (!isSupabaseConfigured) {
          await secureStoreAdapter.removeItem('veloway:route-draft:v1');
          return;
        }
        let signOutError: Error | null = null;
        try {
          const { error } = await supabase.auth.signOut({ scope: 'global' });
          signOutError = error;
        } finally {
          await secureStoreAdapter.removeItem('veloway:route-draft:v1');
        }
        if (signOutError) throw signOutError;
      },
    }),
    [loading, session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
