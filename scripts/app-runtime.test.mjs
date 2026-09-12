import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  emulatorNeedsDiskCleanup,
  ensureMobileEnvironment,
  nearestExistingPath,
  parseAdbDevices,
  parseEnvText,
  parseLinuxProcessStartTime,
  parseNativeNaverClientId,
  resolveMobileEnvironment,
  runAppDev,
  shouldTryAndroidBuildCleanup,
  updateEnvText,
  validateGatewayCanary,
  validateGatewayHealth,
  validateMobileEnvironment,
} from './app-runtime.mjs';

describe('RideKorea app runtime checks', () => {
  it('keeps app startup and package commands independent from external AI review', () => {
    const scripts = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts;
    expect(runAppDev.toString()).not.toMatch(/claude|review:/i);
    expect(JSON.stringify(scripts)).not.toMatch(/claude|test:review-routing/i);
  });
  it('parses env files without exposing comments or quotes', () => {
    expect(parseEnvText("# comment\nA=one\nB='two'\nC=\"three\"\n")).toEqual({ A: 'one', B: 'two', C: 'three' });
  });

  it('requires configured public mobile values and a valid routing URL', () => {
    expect(validateMobileEnvironment({
      EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'client',
      EXPO_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
    })).toMatchObject({ ok: true, routingUrl: 'http://localhost:4100' });
    expect(validateMobileEnvironment({
      EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'REPLACE_ME',
      EXPO_PUBLIC_SUPABASE_URL: 'not-a-url',
    }).ok).toBe(false);
    expect(validateMobileEnvironment({
      EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'client',
      EXPO_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_must_be_rejected',
    }).ok).toBe(false);
    expect(validateMobileEnvironment({
      EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'client',
      EXPO_PUBLIC_SUPABASE_URL: 'https://REPLACE_ME.supabase.co',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_configured',
    }).ok).toBe(false);
    expect(validateMobileEnvironment({
      EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'client',
      EXPO_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'eyJlegacy.anon.jwt',
    }).ok).toBe(false);
  });

  it('recovers placeholder mobile values from safe local public configuration', () => {
    const resolution = resolveMobileEnvironment({
      EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'REPLACE_ME',
      EXPO_PUBLIC_SUPABASE_URL: 'https://YOUR_PROJECT.supabase.co',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_REPLACE_ME',
    }, {
      nativeAndroidManifestText: `
        <meta-data android:name="com.naver.maps.map.CLIENT_ID" android:value="naver-public-client" />
      `,
      supabaseStatusText: `
        API_URL="http://127.0.0.1:54321"
        PUBLISHABLE_KEY="sb_publishable_local_public"
        SECRET_KEY="must-not-be-copied"
      `,
    });

    expect(resolution.values).toMatchObject({
      EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'naver-public-client',
      EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local_public',
    });
    expect(resolution.updates).not.toHaveProperty('SECRET_KEY');
  });

  it('preserves valid mobile settings instead of replacing them with local defaults', () => {
    const values = {
      EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'configured-naver-client',
      EXPO_PUBLIC_SUPABASE_URL: 'https://configured.supabase.co',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_configured',
    };
    expect(resolveMobileEnvironment(values, {
      processValues: {
        EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'different-client',
        EXPO_PUBLIC_SUPABASE_URL: 'https://different.supabase.co',
        EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_different',
      },
      nativeAndroidManifestText: '<meta-data android:name="com.naver.maps.map.CLIENT_ID" android:value="native-client" />',
      supabaseStatusText: 'API_URL="http://127.0.0.1:54321"\nPUBLISHABLE_KEY="sb_publishable_local"',
    })).toEqual({ values, updates: {}, updateSources: {} });
  });

  it('updates env files without dropping unrelated values or comments', () => {
    expect(updateEnvText('# local only\nA=one\nEXPO_PUBLIC_NAVER_MAP_CLIENT_ID=REPLACE_ME\n', {
      EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'recovered-client',
      EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
    })).toBe(
      '# local only\nA=one\nEXPO_PUBLIC_NAVER_MAP_CLIENT_ID=recovered-client\nEXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321\n',
    );
  });

  it('updates every duplicate env definition so last-value parsing cannot bypass validation', () => {
    const updated = updateEnvText(
      'EXPO_PUBLIC_NAVER_MAP_CLIENT_ID=old\nEXPO_PUBLIC_NAVER_MAP_CLIENT_ID=REPLACE_ME\n',
      { EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'recovered-client' },
    );
    expect(updated).toBe(
      'EXPO_PUBLIC_NAVER_MAP_CLIENT_ID=recovered-client\nEXPO_PUBLIC_NAVER_MAP_CLIENT_ID=recovered-client\n',
    );
    expect(parseEnvText(updated).EXPO_PUBLIC_NAVER_MAP_CLIENT_ID).toBe('recovered-client');
  });

  it('rejects line breaks in repaired env values', () => {
    expect(() => updateEnvText('', { EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'valid\nINJECTED=value' }))
      .toThrow('줄바꿈을 사용할 수 없습니다');
  });

  it('reads the public client ID from a generated Android manifest', () => {
    expect(parseNativeNaverClientId(
      '<meta-data android:value="native-client" android:name="com.naver.maps.map.CLIENT_ID" />',
    )).toBe('native-client');
    expect(parseNativeNaverClientId(
      '<meta-data android:name="com.naver.maps.map.CLIENT_ID" android:value="NAVER_CLIENT_ID_REQUIRED" />',
    )).toBeUndefined();
    expect(parseNativeNaverClientId(
      '<meta-data android:name="com.naver.maps.map.CLIENT_ID" android:value="@string/naver_map_client_id" />',
    )).toBeUndefined();
    expect(parseNativeNaverClientId(
      '<meta-data android:name="com.naver.maps.map.CLIENT_ID" android:value="${NAVER_CLIENT_ID}" />',
    )).toBeUndefined();
  });

  it('cleans generated Android outputs only when emulator disk space is below 5 GiB', () => {
    expect(emulatorNeedsDiskCleanup(4.9 * 1024 ** 3)).toBe(true);
    expect(emulatorNeedsDiskCleanup(5 * 1024 ** 3)).toBe(false);
    expect(emulatorNeedsDiskCleanup(Number.NaN)).toBe(true);
    expect(shouldTryAndroidBuildCleanup(4.9 * 1024 ** 3, true)).toBe(true);
    expect(shouldTryAndroidBuildCleanup(4.9 * 1024 ** 3, false)).toBe(false);
    expect(nearestExistingPath(path.join(tmpdir(), 'missing', 'nested'))).toBe(tmpdir());
  });

  it('does not combine a remote Supabase URL with a local publishable key', () => {
    const resolution = resolveMobileEnvironment({
      EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'configured-client',
      EXPO_PUBLIC_SUPABASE_URL: 'https://remote.supabase.co',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'REPLACE_ME',
    }, {
      supabaseStatusText: 'API_URL="http://127.0.0.1:54321"\nPUBLISHABLE_KEY="sb_publishable_local"',
    });
    expect(resolution.values.EXPO_PUBLIC_SUPABASE_URL).toBe('https://remote.supabase.co');
    expect(resolution.values.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBe('REPLACE_ME');
    expect(resolution.updates).toEqual({});
  });

  it('keeps unresolved Supabase placeholders unresolved when local status is unavailable', () => {
    const resolution = resolveMobileEnvironment({
      EXPO_PUBLIC_SUPABASE_URL: 'https://YOUR_PROJECT.supabase.co',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_REPLACE_ME',
    }, { supabaseStatusText: 'not parseable' });
    expect(resolution.updates).toEqual({});
    expect(validateMobileEnvironment(resolution.values).ok).toBe(false);
  });

  it('creates a missing mobile env file with public values and mode 0600', () => {
    const fixture = mkdtempSync(path.join(tmpdir(), 'ridekorea-app-env-'));
    const mobileEnvFile = path.join(fixture, 'mobile', '.env.local');
    const androidManifestFile = path.join(fixture, 'AndroidManifest.xml');
    writeFileSync(
      androidManifestFile,
      '<meta-data android:name="com.naver.maps.map.CLIENT_ID" android:value="native-client" />',
    );
    try {
      const values = ensureMobileEnvironment({
        mobileEnvFile,
        androidManifestFile,
        processValues: {},
        readLocalSupabaseStatus: () => (
          'API_URL="http://127.0.0.1:54321"\nPUBLISHABLE_KEY="sb_publishable_local_public"'
        ),
        startSupabase: () => { throw new Error('must not start'); },
      });
      expect(values).toMatchObject({
        EXPO_PUBLIC_NAVER_MAP_CLIENT_ID: 'native-client',
        EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
        EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local_public',
      });
      expect(Object.keys(parseEnvText(readFileSync(mobileEnvFile, 'utf8'))).sort()).toEqual([
        'EXPO_PUBLIC_NAVER_MAP_CLIENT_ID',
        'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
        'EXPO_PUBLIC_SUPABASE_URL',
      ]);
      expect(statSync(mobileEnvFile).mode & 0o777).toBe(0o600);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('does not start Supabase or partially create a file when app:env cannot recover values', () => {
    const fixture = mkdtempSync(path.join(tmpdir(), 'ridekorea-app-env-failure-'));
    const mobileEnvFile = path.join(fixture, '.env.local');
    let startCalls = 0;
    try {
      expect(() => ensureMobileEnvironment({
        mobileEnvFile,
        androidManifestFile: path.join(fixture, 'missing-manifest.xml'),
        processValues: {},
        readLocalSupabaseStatus: () => '',
        startSupabase: () => { startCalls += 1; },
      })).toThrow(/pnpm supabase:start/);
      expect(startCalls).toBe(0);
      expect(existsSync(mobileEnvFile)).toBe(false);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('starts Supabase only for the app:dev recovery mode and then re-resolves public values', () => {
    const fixture = mkdtempSync(path.join(tmpdir(), 'ridekorea-app-dev-env-'));
    const mobileEnvFile = path.join(fixture, '.env.local');
    const androidManifestFile = path.join(fixture, 'AndroidManifest.xml');
    writeFileSync(
      androidManifestFile,
      '<meta-data android:name="com.naver.maps.map.CLIENT_ID" android:value="native-client" />',
    );
    let started = false;
    try {
      expect(ensureMobileEnvironment({
        startLocalSupabase: true,
        mobileEnvFile,
        androidManifestFile,
        processValues: {},
        readLocalSupabaseStatus: () => started
          ? 'API_URL="http://127.0.0.1:54321"\nPUBLISHABLE_KEY="sb_publishable_started_public"'
          : '',
        startSupabase: () => { started = true; },
      })).toMatchObject({ EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_started_public' });
      expect(started).toBe(true);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('distinguishes ready, offline, and unauthorized adb devices', () => {
    expect(parseAdbDevices('List of devices attached\nemulator-5554\tdevice product:sdk\nphone\toffline\nother\tunauthorized\n'))
      .toEqual([
        { serial: 'emulator-5554', state: 'device' },
        { serial: 'phone', state: 'offline' },
        { serial: 'other', state: 'unauthorized' },
      ]);
  });

  it('reads the Linux process start-time field without being confused by spaces in the command name', () => {
    const fieldsAfterCommand = ['S', ...Array.from({ length: 18 }, (_, index) => String(index + 1)), '987654', '21'];
    expect(parseLinuxProcessStartTime(`123 (pnpm app dev) ${fieldsAfterCommand.join(' ')}`)).toBe('987654');
    expect(parseLinuxProcessStartTime('not a proc stat line')).toBeNull();
  });

  it('accepts only a real Valhalla gateway health response', () => {
    expect(validateGatewayHealth({ status: 'ok', routingProvider: 'valhalla', graphVersion: 'local-osm' }))
      .toMatchObject({ graphVersion: 'local-osm' });
    expect(() => validateGatewayHealth({ status: 'ok', routingProvider: 'mock', graphVersion: 'mock' })).toThrow(/Valhalla/);
  });

  it('validates the fixed Han river route canary', () => {
    const result = validateGatewayCanary({
      candidates: [{
        distanceMeters: 10_000,
        graphVersion: 'local-osm',
        geometry: { coordinates: [[126.9, 37.5], [127, 37.51]] },
      }],
    });
    expect(result).toEqual({ candidateCount: 1, distanceMeters: 10_000, graphVersion: 'local-osm' });
    expect(() => validateGatewayCanary({ candidates: [] })).toThrow(/후보/);
    expect(() => validateGatewayCanary({
      candidates: [{
        distanceMeters: 10_000,
        graphVersion: 'mock:e2e-fixture',
        geometry: { coordinates: [[126.9, 37.5], [127, 37.51]] },
      }],
    })).toThrow(/모의 경로/);
  });
});
