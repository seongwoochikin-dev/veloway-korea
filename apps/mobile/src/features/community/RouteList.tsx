import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/theme';
import { Icon, RideIllustration, type IconName } from '@/ui/Icon';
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
const presetIcons: Record<CommunityRoute['preset'], IconName> = { balanced: 'compass', safer: 'shield', low_climb: 'mountain', paved: 'road' };
const difficultyLabels = { easy: '쉬움', moderate: '보통', hard: '어려움' };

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
      {routes.length === 0 && <View style={styles.emptyState}><RideIllustration /><Text style={styles.empty}>{isSupabaseConfigured ? emptyMessage : '코스 연결 준비 중'}</Text>{isSupabaseConfigured && <Pressable accessibilityRole="button" onPress={() => void refresh()} style={styles.retry}><Icon name="undo" size={18} color={colors.primary} /><Text style={styles.retryText}>새로고침</Text></Pressable>}</View>}
      {routes.map((route, index) => (
        <View key={route.id} style={styles.card} testID={`route-card-${index}`}>
          <View style={styles.cardHeader}>
            <View style={styles.routeArt}><Icon name={presetIcons[route.preset] ?? 'bike'} size={34} color={colors.primary} /></View>
            <View style={{ flex: 1 }}><Text style={styles.badge}>{route.region || '수도권'}</Text><Text numberOfLines={2} style={styles.title}>{route.name}</Text><Text numberOfLines={1} style={styles.author}>{route.owner?.display_name ?? '라이더'}</Text></View>
            <Pressable accessibilityRole="button" accessibilityLabel={`${route.name} 상세`} style={styles.action} testID={`route-info-${index}`} onPress={() => Alert.alert(route.name, [difficultyLabels[route.difficulty], route.description, `거리 ${route.stats?.distance_meters != null ? `${(route.stats.distance_meters / 1000).toFixed(1)} km` : '미확인'}`].filter(Boolean).join('\n'))}><Icon name="info" size={20} color={colors.muted} /></Pressable>
          </View>
          <View style={styles.metrics}>
            <Icon name="route" size={18} color={colors.primary} /><Text style={styles.metricText}>{route.stats?.distance_meters != null ? `${(route.stats.distance_meters / 1000).toFixed(1)} km` : '—'}</Text>
            <Icon name="mountain" size={18} color={colors.muted} /><Text style={styles.metricText}>{route.stats?.ascent_meters != null ? `${route.stats.ascent_meters}m` : '—'}</Text>
            <Icon name="heart" size={18} color={colors.muted} /><Text style={styles.metricText}>{route.like_count}</Text>
          </View>
          <View style={styles.actions}>
            {onLike && <Pressable accessibilityRole="button" accessibilityLabel={`${route.name} 좋아요`} testID={`route-like-${index}`} onPress={() => void onLike(route.id)} style={styles.action}><Icon name="heart" color={colors.primary} /></Pressable>}
            {onBookmark && <Pressable accessibilityRole="button" accessibilityLabel={`${route.name} 저장`} testID={`route-bookmark-${index}`} onPress={() => void onBookmark(route.id)} style={styles.action}><Icon name="bookmark" color={colors.primary} /></Pressable>}
            {onClone && <Pressable accessibilityRole="button" accessibilityLabel={`${route.name} 복제`} testID={`route-clone-${index}`} onPress={() => void onClone(route.id)} style={styles.action}><Icon name="copy" color={colors.muted} /></Pressable>}
            {onReport && <Pressable accessibilityRole="button" accessibilityLabel={`${route.name} 신고`} testID={`route-report-${index}`} onPress={() => void onReport(route.id)} style={[styles.action, { marginLeft: 'auto' }]}><Icon name="flag" color={colors.muted} /></Pressable>}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loader: { flex: 1 },
  list: { padding: 18, gap: 12, flexGrow: 1 },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 12 },
  emptyState: { marginTop: 32, alignItems: 'center' },
  retry: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, marginTop: 12 },
  retryText: { color: colors.primary, fontWeight: '700' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  routeArt: { width: 60, height: 68, backgroundColor: colors.primarySoft, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: colors.card, borderRadius: 18, padding: 16, borderWidth: 1, borderColor: colors.border },
  badge: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  title: { color: colors.ink, fontSize: 18, fontWeight: '800', marginTop: 6 },
  author: { color: colors.muted, fontSize: 12, marginTop: 5 },
  metrics: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  metricText: { color: colors.ink, marginRight: 8, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  action: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
});
