import type { ExpoConfig } from 'expo/config';
import appConstants from './app.constants.json';

const isE2E = process.env.RIDEKOREA_E2E === 'true';
const buildProfile = process.env.EAS_BUILD_PROFILE;
if (isE2E && buildProfile !== undefined && buildProfile !== 'e2e') {
  throw new Error('RIDEKOREA_E2E는 로컬 또는 e2e 빌드 프로필에서만 사용할 수 있습니다.');
}

// Expo SDK 57 / React Native 0.86 only supports the New Architecture, so the
// removed `newArchEnabled` config switch must not be reintroduced.
const config: ExpoConfig = {
  name: isE2E ? 'RideKorea E2E' : 'RideKorea',
  slug: 'veloway-korea',
  scheme: isE2E ? `${appConstants.scheme}e2e` : appConstants.scheme,
  version: '0.1.0',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  ios: {
    supportsTablet: false,
    bundleIdentifier: isE2E ? 'kr.co.ridekr.app.e2e' : 'kr.co.ridekr.app',
  },
  android: {
    package: isE2E ? 'kr.co.ridekr.app.e2e' : 'kr.co.ridekr.app',
    adaptiveIcon: { backgroundColor: '#DDF7E8' },
  },
  plugins: [
    'expo-router',
    [
      '@mj-studio/react-native-naver-map',
      { client_id: process.env.EXPO_PUBLIC_NAVER_MAP_CLIENT_ID ?? 'NAVER_CLIENT_ID_REQUIRED' },
    ],
    [
      'expo-build-properties',
      {
        android: {
          extraMavenRepos: ['https://repository.map.naver.com/archive/maven'],
          // Local Supabase and the deterministic routing fixture use adb-reversed
          // HTTP ports. Preview/production profiles cannot enable E2E mode.
          usesCleartextTraffic: isE2E,
        },
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission: '코스 출발점을 찾기 위해 현재 위치를 사용합니다.',
      },
    ],
  ],
  extra: {
    e2e: isE2E,
    oauthRedirectScheme: isE2E ? `${appConstants.scheme}e2e` : appConstants.scheme,
  },
  experiments: { typedRoutes: true },
};

export default config;
