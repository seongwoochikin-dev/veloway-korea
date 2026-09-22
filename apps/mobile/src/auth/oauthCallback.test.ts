import { describe, expect, it, vi } from 'vitest';
import appConstants from '../../app.constants.json';

vi.mock('expo-constants', () => ({
  default: { expoConfig: { extra: { e2e: false, oauthRedirectScheme: 'veloway' } } },
}));
import {
  isExpectedOAuthCallback,
  OAuthCallbackError,
  OAUTH_REDIRECT_PATH,
  OAUTH_REDIRECT_SCHEME,
  parseOAuthCallback,
} from './oauthCallback';

const redirectUrl = `${appConstants.scheme}://auth/callback`;

describe('OAuth callback validation', () => {
  it('uses the app-level scheme and redirect path contract', () => {
    expect(OAUTH_REDIRECT_SCHEME).toBe(appConstants.scheme);
    expect(OAUTH_REDIRECT_PATH).toBe(appConstants.oauthRedirectPath);
  });

  it('accepts an authorization code from the configured callback', () => {
    expect(parseOAuthCallback(`${redirectUrl}?code=one-time-code`, redirectUrl)).toEqual({
      code: 'one-time-code',
    });
  });

  it('preserves a PKCE flow identifier when the SDK includes it', () => {
    expect(parseOAuthCallback(`${redirectUrl}?code=one-time-code&sb_flow_id=flow-a`, redirectUrl))
      .toEqual({ code: 'one-time-code', flowId: 'flow-a' });
  });

  it.each(['code=', 'code=%20', 'code=first&code=second'])('rejects ambiguous or empty codes: %s', (query) => {
    expect(() => parseOAuthCallback(`${redirectUrl}?${query}`, redirectUrl)).toThrow(OAuthCallbackError);
  });

  it('accepts the same callback with a trailing slash', () => {
    expect(isExpectedOAuthCallback('veloway://auth/callback/?code=value', redirectUrl)).toBe(true);
  });

  it('accepts host and protocol case normalization without weakening path checks', () => {
    expect(isExpectedOAuthCallback('VELOway://AUTH/callback?code=value', redirectUrl)).toBe(true);
  });

  it('accepts an authorization code from the exact dev-client callback', () => {
    const devRedirectUrl = 'veloway://10.0.0.5:8081/--/auth/callback';

    expect(parseOAuthCallback(`${devRedirectUrl}?code=dev-code`, devRedirectUrl)).toEqual({
      code: 'dev-code',
    });
    expect(isExpectedOAuthCallback(
      'veloway://10.0.0.6:8081/--/auth/callback?code=dev-code',
      devRedirectUrl,
    )).toBe(false);
  });

  it.each([
    'evil://auth/callback?code=stolen',
    'veloway://attacker/callback?code=stolen',
    'veloway://auth/other?code=stolen',
  ])('rejects a callback outside the configured app route: %s', (callbackUrl) => {
    expect(() => parseOAuthCallback(callbackUrl, redirectUrl)).toThrow(
      'RideKorea가 요청한 로그인 응답이 아닙니다.',
    );
  });

  it('shows a safe message when the user denies access', () => {
    expect(() => parseOAuthCallback(`${redirectUrl}?error=access_denied&error_description=private`, redirectUrl))
      .toThrow('로그인이 취소되었습니다.');
  });

  it('does not expose an arbitrary provider error description', () => {
    expect(() => parseOAuthCallback(`${redirectUrl}#error=server_error&error_description=sensitive`, redirectUrl))
      .toThrow('로그인 제공자가 인증을 완료하지 못했습니다.');
  });

  it('rejects a callback without an authorization code', () => {
    expect(() => parseOAuthCallback(redirectUrl, redirectUrl)).toThrow(OAuthCallbackError);
  });

  it('rejects malformed URLs', () => {
    expect(() => parseOAuthCallback('not a url', redirectUrl)).toThrow('로그인 응답 주소가 올바르지 않습니다.');
  });

  it('ignores implicit-flow tokens and never includes them in an error', () => {
    const callback = `${redirectUrl}#code=fragment-code&access_token=private-token`;

    try {
      parseOAuthCallback(callback, redirectUrl);
      throw new Error('Expected callback parsing to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(OAuthCallbackError);
      expect((error as OAuthCallbackError).reason).toBe('missing_code');
      expect((error as Error).message).not.toContain('private-token');
      expect((error as Error).message).not.toContain('fragment-code');
    }
  });
});
