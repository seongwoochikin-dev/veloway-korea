import Constants from 'expo-constants';
import appConstants from '../../app.constants.json';
import { resolveOAuthRedirectScheme } from '../config/e2eBuild';

export const OAUTH_REDIRECT_SCHEME = resolveOAuthRedirectScheme(
  appConstants.scheme,
  process.env.EXPO_PUBLIC_E2E_MODE,
  Constants.expoConfig?.extra?.e2e,
  Constants.expoConfig?.extra?.oauthRedirectScheme,
);
export const OAUTH_REDIRECT_PATH = appConstants.oauthRedirectPath;

export type OAuthCallbackFailureReason =
  | 'invalid_callback_url'
  | 'invalid_redirect_config'
  | 'unexpected_redirect'
  | 'access_denied'
  | 'provider_error'
  | 'missing_code';

export class OAuthCallbackError extends Error {
  constructor(message: string, readonly reason: OAuthCallbackFailureReason) {
    super(message);
    this.name = 'OAuthCallbackError';
  }
}

function normalizedPathname(pathname: string) {
  const normalized = pathname.replace(/\/+$/, '');
  return normalized || '/';
}

function parseUrl(value: string, message: string, reason: OAuthCallbackFailureReason) {
  try {
    return new URL(value);
  } catch {
    throw new OAuthCallbackError(message, reason);
  }
}

function urlsMatch(callback: URL, expected: URL) {
  return callback.protocol.toLowerCase() === expected.protocol.toLowerCase()
    && callback.hostname.toLowerCase() === expected.hostname.toLowerCase()
    && callback.port === expected.port
    && normalizedPathname(callback.pathname) === normalizedPathname(expected.pathname);
}

export function isExpectedOAuthCallback(callbackUrl: string, redirectUrl: string) {
  const callback = parseUrl(
    callbackUrl,
    '로그인 응답 주소가 올바르지 않습니다.',
    'invalid_callback_url',
  );
  const expected = parseUrl(
    redirectUrl,
    '앱 로그인 설정이 올바르지 않습니다.',
    'invalid_redirect_config',
  );

  return urlsMatch(callback, expected);
}

export function parseOAuthCallback(callbackUrl: string, redirectUrl: string) {
  const callback = parseUrl(
    callbackUrl,
    '로그인 응답 주소가 올바르지 않습니다.',
    'invalid_callback_url',
  );
  const expected = parseUrl(
    redirectUrl,
    '앱 로그인 설정이 올바르지 않습니다.',
    'invalid_redirect_config',
  );

  if (!urlsMatch(callback, expected)) {
    throw new OAuthCallbackError('RideKorea가 요청한 로그인 응답이 아닙니다.', 'unexpected_redirect');
  }

  const fragment = new URLSearchParams(callback.hash.replace(/^#/, ''));
  const providerError = callback.searchParams.get('error') ?? fragment.get('error');

  if (providerError) {
    throw new OAuthCallbackError(
      providerError === 'access_denied'
        ? '로그인이 취소되었습니다.'
        : '로그인 제공자가 인증을 완료하지 못했습니다.',
      providerError === 'access_denied' ? 'access_denied' : 'provider_error',
    );
  }

  const codes = callback.searchParams.getAll('code');
  const code = codes[0];
  if (codes.length !== 1 || !code?.trim()) {
    throw new OAuthCallbackError(
      '인증 코드를 받지 못했습니다. 다시 로그인해 주세요.',
      'missing_code',
    );
  }

  const flowId = callback.searchParams.get('sb_flow_id');
  return { code, ...(flowId ? { flowId } : {}) };
}
