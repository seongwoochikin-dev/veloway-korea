import { useCallback } from 'react';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '@/theme';
import { listSavedRoutes } from './communityApi';
import { RouteList } from './RouteList';

export function SavedRoutesScreen() {
  const loader = useCallback(listSavedRoutes, []);
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <Text style={styles.title}>저장한 코스</Text>
      <RouteList loader={loader} emptyMessage="저장한 코스가 없습니다." />
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  title: { color: colors.ink, fontSize: 26, fontWeight: '800', paddingHorizontal: 20, paddingTop: 16 },
});
