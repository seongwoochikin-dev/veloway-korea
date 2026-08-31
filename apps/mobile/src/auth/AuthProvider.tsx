import type { Session } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import { makeRedirectUri } from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { createContext, type PropsWithChildren, useContext, useEffect, useMemo, useState } from 'react';
import { isSupabaseConfigured, secureStoreAdapter, supabase } from '@/lib/supabase';
import { isE2EFeatureEnabled } from '@/config/e2eBuild';
import {
  OAUTH_REDIRECT_PATH,
  OAUTH_REDIRECT_SCHEME,
  OAuthCallbackError,
  parseOAuthCallback,
} from './oauthCallback';

WebBrowser.maybeCompleteAuthSession();

type AuthContextValue = {
  session: Session | null;
  loading: boolean;
  signIn: (provider: 'google' | 'apple') => Promise<void>;
  signInForE2E: () => Promise<void>;
  signOut: () => Promise<void>;
};

export const isE2EAuthEnabled = isE2EFeatureEnabled(
  process.env.EXPO_PUBLIC_E2E_MODE,
  Constants.expoConfig?.extra?.e2e,
);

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
        const redirectTo = makeRedirectUri({
          scheme: OAUTH_REDIRECT_SCHEME,
          path: OAUTH_REDIRECT_PATH,
        });
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider,
          options: { redirectTo, skipBrowserRedirect: true },
        });
        if (error) throw error;
        if (!data.url) throw new Error('로그인 URL을 만들지 못했습니다.');
        const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
        if (result.type !== 'success') {
          console.info('OAuth session ended without a callback.', { provider, resultType: result.type });
          return;
        }
        let code: string;
        try {
          ({ code } = parseOAuthCallback(result.url, redirectTo));
        } catch (callbackError) {
          const reason = callbackError instanceof OAuthCallbackError ? callbackError.reason : 'unknown';
          const context = {
            provider,
            reason,
          };
          if (reason === 'access_denied') {
            console.info('OAuth session was cancelled by the user.', context);
            return;
          }
          console.warn('OAuth callback rejected.', context);
          throw callbackError;
        }
        const exchange = await supabase.auth.exchangeCodeForSession(code);
        if (exchange.error) throw exchange.error;
      },
      async signInForE2E() {
        if (!isE2EAuthEnabled) throw new Error('E2E 인증은 전용 테스트 빌드에서만 사용할 수 있습니다.');
        const email = process.env.EXPO_PUBLIC_E2E_EMAIL;
        const password = process.env.EXPO_PUBLIC_E2E_PASSWORD;
        if (!email || !password) throw new Error('E2E 테스트 계정 환경 변수가 없습니다.');
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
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
