import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadConfig() {
  vi.resetModules();
  return (await import('../../app.config')).default;
}

describe('Expo app config E2E isolation', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps the normal application ID and cleartext traffic disabled', async () => {
    vi.stubEnv('RIDEKOREA_E2E', 'false');
    const config = await loadConfig();
    const buildProperties = config.plugins?.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties');

    expect(config.android?.package).toBe('kr.co.ridekr.app');
    expect(config.scheme).toBe('veloway');
    expect(config).not.toHaveProperty('newArchEnabled');
    expect(Array.isArray(buildProperties) && buildProperties[1]).toMatchObject({
      android: { usesCleartextTraffic: false },
    });
    expect(config.extra?.e2e).toBe(false);
  });

  it('uses a separate package only for local or explicit e2e-profile builds', async () => {
    vi.stubEnv('RIDEKOREA_E2E', 'true');
    vi.stubEnv('EAS_BUILD_PROFILE', 'e2e');
    const config = await loadConfig();
    expect(config.android?.package).toBe('kr.co.ridekr.app.e2e');
    expect(config.scheme).toBe('velowaye2e');
    expect(config.extra?.oauthRedirectScheme).toBe('velowaye2e');

    vi.stubEnv('EAS_BUILD_PROFILE', 'staging');
    await expect(loadConfig()).rejects.toThrow(/e2e 빌드 프로필/);
  });
});
