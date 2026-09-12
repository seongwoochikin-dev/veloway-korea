import type { RouteCandidate } from '@veloway/domain';

export const SAFETY_LABELS = { lower_risk: '위험 낮음', caution: '주의', high_risk: '우회 권장', unknown: '자료 부족', walk: '하차·도보' };

export function ratioPresentation(ratio: number | null) {
  return ratio === null
    ? { value: '?', spoken: '미확인', percent: null }
    : { value: `${Math.round(ratio * 100)}%`, spoken: `${Math.round(ratio * 100)}%`, percent: Math.round(ratio * 100) };
}

export function safetyPresentation(candidate?: RouteCandidate) {
  // Walking is a travel instruction, never a replacement for a hazardous road's rating.
  const level = candidate?.roadSafety?.level ?? 'unknown';
  const traffic = candidate?.trafficContext;
  return {
    level,
    label: SAFETY_LABELS[level],
    walking: candidate?.travelMode === 'walk',
    speedValue: candidate?.roadSafety?.maxSpeedLimitKph ?? '?',
    trafficSummary: '교통량·실제 속도 미확인',
    trafficDetail: '경로의 차량 통행량과 실제 차량 주행속도는 미확인입니다.',
    tmsDetail: traffic?.status === 'nearby_only'
      ? `TMS ${traffic.year}년 · 인근 조사 지점의 과거 통계입니다. 같은 도로인지 미검증이므로 안전 점수에 반영하지 않습니다.`
      : traffic?.status === 'no_nearby_station'
        ? `TMS ${traffic.year}년 · 경로 100m 이내 조사 지점 없음`
        : 'TMS 자료 미연결',
  };
}
