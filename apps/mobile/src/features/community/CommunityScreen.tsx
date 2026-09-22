import { useCallback, useState } from 'react';
import { useRouter } from 'expo-router';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '@/theme';
import { useAuth } from '@/auth/AuthProvider';
import { cloneRoute, listCommunityRoutes, reportRoute, toggleBookmark, toggleLike } from './communityApi';
import { RouteList } from './RouteList';

export function CommunityScreen() {
  const { session } = useAuth();
  const router = useRouter();
  const [sort, setSort] = useState<'latest' | 'popular'>('latest');
  const userId = session?.user.id;
  const loader = useCallback(() => listCommunityRoutes(sort, userId), [sort, userId]);
  const requireSignIn = async (operation: () => Promise<void>) => {
    if (!userId) { router.push('/(tabs)/profile'); return; }
    await operation();
  };
  const run = async (operation: () => Promise<void>, message: string) => {
    try { await operation(); Alert.alert(message); } catch (error) { Alert.alert('처리 실패', error instanceof Error ? error.message : '로그인이 필요합니다.'); }
  };
  const confirmReport = (routeId: string) => {
    if (!userId) { router.push('/(tabs)/profile'); return; }
    Alert.alert('신고 이유를 선택해 주세요', '운영자가 코스와 신고 사유를 검토합니다.', [
      { text: '취소', style: 'cancel' },
      { text: '위험한 경로', onPress: () => void run(() => reportRoute(routeId, 'dangerous_route'), '신고를 접수했습니다.') },
      { text: '부적절한 콘텐츠', onPress: () => void run(() => reportRoute(routeId, 'inappropriate_content'), '신고를 접수했습니다.') },
    ]);
  };
  return (
    <SafeAreaView style={styles.screen} edges={['top']} testID="community-screen">
      <View style={styles.header}>
        <Text style={styles.title}>둘러보기</Text>
        <View style={styles.sort}>
          {(['latest', 'popular'] as const).map((value) => (
            <Pressable accessibilityRole="radio" accessibilityState={{ checked: sort === value }} key={value} onPress={() => setSort(value)} style={[styles.sortButton, sort === value && styles.sortActive]} testID={`community-sort-${value}`}>
              <Text style={sort === value ? styles.sortTextActive : styles.sortText}>{value === 'latest' ? '최신' : '인기'}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <RouteList
        key={`${userId ?? 'guest'}:${sort}`}
        loader={loader}
        emptyMessage="첫 코스를 기다리고 있어요"
        onLike={(id) => requireSignIn(() => toggleLike(id))}
        onBookmark={(id) => requireSignIn(() => toggleBookmark(id))}
        onClone={(id) => requireSignIn(() => run(() => cloneRoute(id).then(() => undefined), '내 비공개 코스로 복제했습니다.'))}
        onReport={async (id) => confirmReport(id)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: 20, paddingVertical: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  title: { color: colors.ink, fontSize: 26, fontWeight: '800' },
  sort: { flexDirection: 'row', backgroundColor: '#E8EFEB', padding: 3, borderRadius: 11 },
  sortButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  sortActive: { backgroundColor: 'white' },
  sortText: { color: colors.muted },
  sortTextActive: { color: colors.primary, fontWeight: '700' },
});
