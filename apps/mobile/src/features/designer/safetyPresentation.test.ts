import { describe, expect, it } from 'vitest';
import type { RouteCandidate } from '@veloway/domain';
import { ratioPresentation, safetyPresentation } from './safetyPresentation';

const candidate: RouteCandidate = {
  id: 'test', geometry: { type: 'LineString', coordinates: [[127, 37], [127.01, 37.01]] },
  distanceMeters: 1000, durationSeconds: 200, ascentMeters: 0, pavedRatio: null,
  cyclewayRatio: null, safetyScore: 0, dataConfidence: 'low', warnings: [], graphVersion: 'test',
};
const highRisk: RouteCandidate['roadSafety'] = { level: 'high_risk', roadRatio: 1, sharedPathRatio: 0,
  maxSpeedLimitKph: 80, speedLimitCoverage: 1, trafficVolume: null, observedVehicleSpeedKph: null, reasons: [] };

describe('safety display contracts', () => {
  it('distinguishes missing measurements from a measured zero, including screen reader text', () => {
    expect(ratioPresentation(null)).toEqual({ value: '?', spoken: '미확인', percent: null });
    expect(ratioPresentation(0)).toEqual({ value: '0%', spoken: '0%', percent: 0 });
    expect(ratioPresentation(0.954).value).toBe('95%');
    expect(ratioPresentation(1).percent).toBe(100);
    expect(safetyPresentation(candidate)).toMatchObject({ label: '자료 부족', speedValue: '?' });
    expect(safetyPresentation()).toMatchObject({ level: 'unknown', walking: false });
  });
  it('retains high risk and the dismount instruction together when switching to walking', () => {
    expect(safetyPresentation({ ...candidate, travelMode: 'walk', roadSafety: highRisk }))
      .toMatchObject({ level: 'high_risk', label: '우회 권장', walking: true, speedValue: 80 });
  });
  it.each([['lower_risk', '위험 낮음'], ['caution', '주의'], ['unknown', '자료 부족'], ['walk', '하차·도보']] as const)
  ('labels %s without claiming guaranteed safety', (level, label) => {
    expect(safetyPresentation({ ...candidate, roadSafety: { ...highRisk, level } }).label).toBe(label);
  });
  it('does not turn absent or distant TMS observations into zero traffic', () => {
    expect(safetyPresentation(candidate).tmsDetail).toBe('TMS 자료 미연결');
    expect(safetyPresentation({ ...candidate, trafficContext: { source: 'TMS', radiusMeters: 100, status: 'not_loaded', year: null, stations: [] } }).tmsDetail).toBe('TMS 자료 미연결');
    expect(safetyPresentation({ ...candidate, trafficContext: { source: 'TMS', radiusMeters: 100, status: 'no_nearby_station', year: 2025, stations: [] } }).tmsDetail).toContain('2025년 · 경로 100m 이내 조사 지점 없음');
  });
  it('keeps nearby historical TMS separate from actual route traffic and safety', () => {
    const view = safetyPresentation({ ...candidate, roadSafety: highRisk, trafficContext: { source: 'TMS', radiusMeters: 100, status: 'nearby_only', year: 2025, stations: [] } });
    expect(view.tmsDetail).toContain('과거 통계');
    expect(view.tmsDetail).toContain('같은 도로인지 미검증');
    expect(view.tmsDetail).toContain('안전 점수에 반영하지 않습니다');
    expect(view.trafficSummary).toContain('미확인');
    expect(view.trafficDetail).toContain('실제 차량 주행속도는 미확인');
    expect(view.label).toBe('우회 권장');
  });
});
