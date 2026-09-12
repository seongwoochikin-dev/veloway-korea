import { useState } from 'react';
import type { RouteCandidate } from '@veloway/domain';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/theme';
import { Icon, type IconName } from '@/ui/Icon';
import { DetailSheet } from '@/ui/DetailSheet';

import { ratioPresentation, safetyPresentation } from './safetyPresentation';
export { SAFETY_LABELS } from './safetyPresentation';
export function SafetyBadge({ candidate }: { candidate?: RouteCandidate }) {
  const { level, label } = safetyPresentation(candidate);
  const color = level === 'high_risk' ? colors.danger : level === 'lower_risk' ? colors.primary : colors.warning;
  return <View style={styles.badge}><Icon name={level === 'lower_risk' ? 'shield' : level === 'unknown' ? 'info' : 'warning'} size={16} color={color} /><Text style={[styles.badgeText, { color }]}>{label}</Text></View>;
}
function Ratio({ icon, label, ratio, color }: { icon: IconName; label: string; ratio: number | null; color: string }) {
  const display = ratioPresentation(ratio);
  return <View style={styles.ratio} accessible accessibilityLabel={`${label} ${display.spoken}`}>
    <View style={styles.metricRow}><Icon name={icon} color={color} size={19} /><Text style={styles.value}>{display.value}</Text></View>
    <Text style={styles.label}>{label}</Text>
    <View style={styles.track}>{display.percent !== null && <View style={[styles.fill, { width: `${display.percent}%`, backgroundColor: color }]} />}</View>
  </View>;
}
export function RouteSafetySummary({ candidate, segmentIndex }: { candidate: RouteCandidate; segmentIndex: number }) {
  const [open, setOpen] = useState(false);
  const safety = candidate.roadSafety;
  const traffic = candidate.trafficContext;
  const display = safetyPresentation(candidate);
  return <>
    <View style={styles.card} testID="route-road-safety">
      <Pressable accessibilityRole="button" accessibilityLabel={`${segmentIndex + 1}구간 안전 정보 상세`} testID="route-safety-details" onPress={() => setOpen(true)} style={styles.heading}>
        <SafetyBadge candidate={candidate} />
        {display.walking && <View style={styles.badge}><Icon name="walk" size={16} /><Text style={styles.label}>하차·도보</Text></View>}
        <View style={styles.badge}><Text style={styles.label}>상세</Text><Icon name="chevron" size={15} color={colors.muted} /></View>
      </Pressable>
      <View style={styles.metrics}>
        <Ratio icon="bike" label="자전거길" ratio={candidate.cyclewayRatio} color={colors.primary} />
        <Ratio icon="road" label="차량 혼용" ratio={safety?.roadRatio ?? null} color="#C07822" />
        <View style={styles.ratio} accessible accessibilityLabel={`최고 제한속도 ${safety?.maxSpeedLimitKph ?? '미확인'}`}>
          <View style={styles.speedSign}><Text style={styles.speedValue}>{display.speedValue}</Text></View>
          <Text style={styles.label}>최고 제한 km/h</Text>
        </View>
      </View>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="교통량과 실제 차량 속도 미확인. 근거 보기" style={styles.traffic} testID="route-traffic-details">
        <Icon name="info" size={16} color={colors.muted} /><Text style={styles.label}>{display.trafficSummary}</Text><Icon name="chevron" size={14} color={colors.muted} />
      </Pressable>
    </View>
    <DetailSheet title={`${segmentIndex + 1}구간 · 판단 근거`} visible={open} onClose={() => setOpen(false)}>
      <SafetyBadge candidate={candidate} />
      {display.walking && <Text style={styles.detail}>전 구간 하차하여 자전거를 끌고 걷는 경로입니다.</Text>}
      <Text style={styles.detail}>{candidate.recommendationReason}</Text>
      <Text style={styles.detail}>도색 자전거 차로는 자전거길과 차량 혼용 비율에 모두 포함됩니다. 두 비율은 합계가 100%인 구성이 아닙니다.</Text>
      <Text style={styles.detail}>최고 제한속도 {safety?.maxSpeedLimitKph != null ? `${safety.maxSpeedLimitKph} km/h · 공도 데이터 ${Math.round(safety.speedLimitCoverage * 100)}%` : '미확인'}. 실제 차량 속도와 다릅니다.</Text>
      <Text style={styles.sectionTitle}>교통량 참고</Text>
      <Text style={styles.detail}>{display.trafficDetail}</Text>
      <Text style={styles.detail}>{display.tmsDetail}</Text>
      {traffic?.status === 'nearby_only' && <View style={styles.detailsGroup} testID="route-tms-context">
        {traffic.stations.map((station) => <View key={station.id} style={styles.station}>
          <Text style={styles.sectionTitle}>{station.roadType} {station.routeNumber}호선</Text>
          <Text style={styles.detail}>{station.section} · 지점 {station.stationId}</Text>
          <Text style={styles.value}>{station.aadt === null ? '자료 없음' : `${station.aadt.toLocaleString()}대/일`}</Text>
          <Text style={styles.detail}>연평균 일교통량 · 경로에서 약 {station.distanceMeters}m</Text>
        </View>)}
      </View>}
      {candidate.warnings.length > 0 && <Text style={styles.sectionTitle}>주의사항</Text>}
      {candidate.warnings.map((warning, index) => <View key={index} style={styles.warningRow}><Icon name="info" size={16} color={colors.warning} /><Text style={[styles.detail, { flex: 1 }]}>{warning}</Text></View>)}
    </DetailSheet>
  </>;
}
const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginTop: 12, padding: 12, backgroundColor: colors.background, borderRadius: 16 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, gap: 6, flexWrap: 'wrap' },
  badge: { flexDirection: 'row', gap: 5, alignItems: 'center' }, badgeText: { fontSize: 12, fontWeight: '800' },
  metrics: { flexDirection: 'row', gap: 12, marginTop: 4 }, ratio: { flex: 1, gap: 5, alignItems: 'flex-start' },
  metricRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 }, value: { fontSize: 18, color: colors.ink, fontWeight: '800' },
  label: { color: colors.muted, fontSize: 11 }, track: { height: 5, borderRadius: 3, backgroundColor: '#E2E8E4', width: '100%', overflow: 'hidden' }, fill: { height: '100%', borderRadius: 3 },
  speedSign: { minWidth: 36, minHeight: 32, paddingHorizontal: 4, borderWidth: 2, borderColor: colors.danger, borderRadius: 20, alignItems: 'center', justifyContent: 'center' }, speedValue: { color: colors.ink, fontSize: 15, fontWeight: '800' },
  traffic: { minHeight: 44, flexDirection: 'row', gap: 7, alignItems: 'center', marginTop: 8 },
  detail: { color: colors.muted, fontSize: 14, lineHeight: 21 }, sectionTitle: { color: colors.ink, fontSize: 15, fontWeight: '800' },
  detailsGroup: { gap: 10 }, station: { backgroundColor: colors.background, borderRadius: 12, padding: 12, gap: 5 }, warningRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
});
