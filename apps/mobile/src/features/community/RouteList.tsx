import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/theme';
import { isSupabaseConfigured } from '@/lib/supabase';
import { LatestRequestGuard } from './latestRequestGuard';
import type { CommunityRoute } from './types';

type Props = {
  loader: () => Promise<CommunityRoute[]>;
  emptyMessage: string;
  onLike?: (routeId: string) => Promise<void>;
  onBookmark?: (routeId: string) => Promise<void>;
  onReport?: (routeId: string) => Promise<void>;
  onClone?: (routeId: string) => Promise<void>;
};

export function RouteList({ loader, emptyMessage, onLike, onBookmark, onReport, onClone }: Props) {
  const [routes, setRoutes] = useState<CommunityRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [latestRequest] = useState(() => new LatestRequestGuard());

  const refresh = useCallback(async () => {
    const requestId = latestRequest.begin();
    if (!isSupabaseConfigured) {
      if (latestRequest.isLatest(requestId)) setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const nextRoutes = await loader();
      if (latestRequest.isLatest(requestId)) setRoutes(nextRoutes);
    } catch (error) {
      if (latestRequest.isLatest(requestId)) {
        Alert.alert('목록을 불러오지 못했습니다', error instanceof Error ? error.message : '다시 시도해 주세요.');
      }
    } finally {
      if (latestRequest.isLatest(requestId)) setLoading(false);
    }
  }, [latestRequest, loader]);

  useEffect(() => {
    void refresh();
    return () => latestRequest.invalidate();
  }, [latestRequest, refresh]);

  if (loading && routes.length === 0) return <ActivityIndicator style={styles.loader} color={colors.primary} />;

  return (
    <ScrollView refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} />} contentContainerStyle={styles.list}>
      {routes.length === 0 && <Text style={styles.empty}>{isSupabaseConfigured ? emptyMessage : '환경 변수를 연결하면 실제 코스가 표시됩니다.'}</Text>}
      {routes.map((route, index) => (
        <View key={route.id} style={styles.card} testID={`route-card-${index}`}>
          <Text style={styles.badge}>{route.region || '수도권'} · {route.preset}</Text>
          <Text style={styles.title}>{route.name}</Text>
          <Text style={styles.author}>{route.owner?.display_name ?? '라이더'} · 좋아요 {route.like_count}</Text>
          <Text style={styles.metrics}>
            {((route.stats?.distance_meters ?? 0) / 1000).toFixed(1)} km · 상승 {route.stats?.ascent_meters ?? 0}m · 안전 {route.stats?.safety_score ?? '-'}
          </Text>
          <View style={styles.actions}>
            {onLike && <Pressable accessibilityRole="button" accessibilityLabel={`${route.name} 좋아요`} testID={`route-like-${index}`} onPress={() => void onLike(route.id)} style={styles.action}><Text>좋아요</Text></Pressable>}
            {onBookmark && <Pressable accessibilityRole="button" accessibilityLabel={`${route.name} 저장`} testID={`route-bookmark-${index}`} onPress={() => void onBookmark(route.id)} style={styles.action}><Text>저장</Text></Pressable>}
            {onClone && <Pressable accessibilityRole="button" accessibilityLabel={`${route.name} 복제`} testID={`route-clone-${index}`} onPress={() => void onClone(route.id)} style={styles.action}><Text>복제</Text></Pressable>}
            {onReport && <Pressable accessibilityRole="button" accessibilityLabel={`${route.name} 신고`} testID={`route-report-${index}`} onPress={() => void onReport(route.id)} style={styles.action}><Text style={{ color: colors.danger }}>신고</Text></Pressable>}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loader: { flex: 1 },
  list: { padding: 18, gap: 12, flexGrow: 1 },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 80 },
  card: { backgroundColor: colors.card, borderRadius: 18, padding: 16, borderWidth: 1, borderColor: colors.border },
  badge: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  title: { color: colors.ink, fontSize: 18, fontWeight: '800', marginTop: 6 },
  author: { color: colors.muted, fontSize: 12, marginTop: 5 },
  metrics: { color: colors.ink, marginTop: 13 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  action: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7 },
});
