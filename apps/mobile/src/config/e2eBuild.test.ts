import { describe, expect, it } from 'vitest';
import { isE2EFeatureEnabled, resolveOAuthRedirectScheme, resolveRoutingTimeout } from './e2eBuild';

describe('E2E build guard', () => {
  it('requires both the public and native flags before exposing E2E features', () => {
    expect(isE2EFeatureEnabled('true', true)).toBe(true);
    expect(isE2EFeatureEnabled('true', false)).toBe(false);
    expect(isE2EFeatureEnabled(undefined, true)).toBe(false);
  });

  it('ignores timeout overrides outside a guarded E2E build', () => {
    expect(resolveRoutingTimeout(undefined, false, '500')).toBe(15_000);
    expect(resolveRoutingTimeout('true', true, '1200')).toBe(1_200);
    expect(resolveRoutingTimeout('true', true, 'bad')).toBe(15_000);
    expect(resolveRoutingTimeout('true', true, '499')).toBe(15_000);
  });
});

describe('OAuth redirect scheme isolation', () => {
  it('always uses the production scheme unless both E2E build flags are present', () => {
    expect(resolveOAuthRedirectScheme('veloway', 'true', false, 'velowaye2e')).toBe('veloway');
    expect(resolveOAuthRedirectScheme('veloway', undefined, true, 'velowaye2e')).toBe('veloway');
  });

  it('uses the native E2E scheme only in a guarded test build', () => {
    expect(resolveOAuthRedirectScheme('veloway', 'true', true, 'velowaye2e')).toBe('velowaye2e');
    expect(resolveOAuthRedirectScheme('veloway', 'true', true, undefined)).toBe('velowaye2e');
  });
});
