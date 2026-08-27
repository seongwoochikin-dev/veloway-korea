import type { ExpoConfig } from 'expo/config';
import appConstants from './app.constants.json';

const config: ExpoConfig = {
  name: 'RideKorea',
  slug: 'veloway-korea',
  scheme: appConstants.scheme,
  version: '0.1.0',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  newArchEnabled: true,
  ios: {
    supportsTablet: false,
    bundleIdentifier: 'kr.co.ridekr.app',
  },
  android: {
    package: 'kr.co.ridekr.app',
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
      { android: { extraMavenRepos: ['https://repository.map.naver.com/archive/maven'] } },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission: '코스 출발점을 찾기 위해 현재 위치를 사용합니다.',
      },
    ],
  ],
  experiments: { typedRoutes: true },
};

export default config;
