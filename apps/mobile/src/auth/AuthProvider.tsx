import type { Session } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import { makeRedirectUri } from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { isSupabaseConfigured, secureStoreAdapter, supabase } from '@/lib/supabase';
import { isE2EFeatureEnabled } from '@/config/e2eBuild';
import { AuthCodeExchange, emailAuthErrorMessage, normalizeSignInEmail } from './emailAuth';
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
  sendSignInEmail: (email: string) => Promise<void>;
  completeSignIn: (url: string) => Promise<void>;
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
  const signInRequest = useRef(false);
  const redirectTo = makeRedirectUri({ scheme: OAUTH_REDIRECT_SCHEME, path: OAUTH_REDIRECT_PATH });
  const [codeExchange] = useState(() => new AuthCodeExchange(async (code, flowId) => {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
    if (error) throw error;
    if (!data.session) throw new Error('로그인을 완료하지 못했습니다.');
    setSession(data.session);
  }));
  const completeSignIn = useCallback(async (url: string) => {
    const { code, flowId } = parseOAuthCallback(url, redirectTo);
    await codeExchange.run(code, flowId);
  }, [codeExchange, redirectTo]);
  const sendSignInEmail = useCallback(async (value: string) => {
    if (!isSupabaseConfigured) throw new Error('로그인 연결을 준비 중이에요.');
    const email = normalizeSignInEmail(value);
    if (signInRequest.current) throw new Error('진행 중인 로그인 요청을 기다려 주세요.');
    signInRequest.current = true;
    try {
      const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo, shouldCreateUser: true } });
      if (error) throw new Error(emailAuthErrorMessage(error));
    } finally {
      signInRequest.current = false;
    }
  }, [redirectTo]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    let authChanged = false;
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      authChanged = true;
      if (active) setSession(nextSession);
    });
    void supabase.auth.getSession()
      .then(({ data }) => { if (active && !authChanged) setSession(data.session); })
      .catch(() => { if (active && !authChanged) setSession(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; data.subscription.unsubscribe(); };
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
      sendSignInEmail,
      completeSignIn,
      async signIn(provider) {
        if (!isSupabaseConfigured) throw new Error('Supabase 환경 변수가 설정되지 않았습니다.');
        if (signInRequest.current) throw new Error('진행 중인 로그인 요청을 기다려 주세요.');
        signInRequest.current = true;
        try {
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
          try {
            await completeSignIn(result.url);
          } catch (callbackError) {
            const reason = callbackError instanceof OAuthCallbackError ? callbackError.reason : 'unknown';
            const context = { provider, reason };
            if (reason === 'access_denied') {
              console.info('OAuth session was cancelled by the user.', context);
              return;
            }
            console.warn('OAuth callback rejected.', context);
            throw callbackError;
          }
        } finally {
          signInRequest.current = false;
        }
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
    [completeSignIn, loading, redirectTo, sendSignInEmail, session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
