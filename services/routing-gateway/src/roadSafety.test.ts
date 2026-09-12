import { describe, expect, it } from 'vitest';
import { analyzeEdges, rankCandidates } from './roadSafety.js';
import type { RouteCandidate } from '@veloway/domain';

function candidate(id: string, distance: number, edges: Parameters<typeof analyzeEdges>[0]): RouteCandidate {
  const metrics = analyzeEdges(edges);
  return { id, distanceMeters: distance, durationSeconds: 100, ascentMeters: 0, geometry: { type: 'LineString', coordinates: [[127, 37], [127.1, 37.1]] }, ...metrics, dataConfidence: metrics.confidence, graphVersion: 'test' };
}

describe('conservative road assessment and recommendation', () => {
  it('does not count a bicycle network or a shared lane as a cycleway', () => {
    const result = analyzeEdges([{ length: 2, use: 'road', bicycle_network: 1, cycle_lane: 'shared', speed_limit: 30 }]);
    expect(result.cyclewayRatio).toBe(0);
    expect(result.roadSafety.roadRatio).toBe(1);
  });
  it('does not let a short high-speed section disappear into a cycleway average', () => {
    const result = analyzeEdges([{ length: 99, use: 'cycleway', surface: 'paved' }, { length: 1, use: 'road', speed_limit: 80, surface: 'paved' }]);
    expect(result.roadSafety.level).toBe('high_risk');
    expect(result.safetyScore).toBeLessThanOrEqual(45);
    expect(result.roadSafety.maxSpeedLimitKph).toBe(80);
  });
  it('keeps traffic unknown even on a mapped slow residential road', () => {
    const result = analyzeEdges([{ length: 1, use: 'road', road_class: 'residential', speed_limit: 30, surface: 'paved' }]);
    expect(result.roadSafety).toMatchObject({ level: 'caution', trafficVolume: null, observedVehicleSpeedKph: null, speedLimitCoverage: 1 });
    expect(result.confidence).toBe('medium');
  });
  it('treats missing or invalid speed as unknown and never adds a preset safety bonus', () => {
    for (const speed_limit of [undefined, 0, -20, NaN]) {
      const edges = [{ length: 1, use: 'road', speed_limit, surface: 'paved' }];
      expect(analyzeEdges(edges, 'safer')).toEqual(analyzeEdges(edges, 'balanced'));
      expect(analyzeEdges(edges).roadSafety.level).toBe('unknown');
      expect(analyzeEdges(edges).roadSafety.maxSpeedLimitKph).toBeNull();
    }
  });
  it('counts a painted lane as infrastructure but still evaluates its vehicle exposure', () => {
    const result = analyzeEdges([{ length: 1, use: 'road', cycle_lane: 'dedicated', speed_limit: 70 }]);
    expect(result.cyclewayRatio).toBe(1);
    expect(result.roadSafety.level).toBe('high_risk');
  });
  it('flags wide roads, tunnels and stairs, and bounds the score', () => {
    const result = analyzeEdges([{ length: 1, use: 'steps', tunnel: true, road_class: 'trunk', lane_count: 6, speed_limit: 100 }]);
    expect(result.safetyScore).toBeGreaterThanOrEqual(0);
    expect(result.warnings.join(' ')).toMatch(/4차로/);
    expect(result.warnings.join(' ')).toMatch(/계단/);
  });
  it('returns unknown for no usable attributes and partial coverage', () => {
    expect(analyzeEdges([]).roadSafety.level).toBe('unknown');
    expect(analyzeEdges([{ length: 1, use: 'cycleway' }, { length: 1 }]).cyclewayRatio).toBeNull();
    expect(analyzeEdges([{ length: -1 }, { length: NaN }]).confidence).toBe('low');
  });
  it('prefers a reasonable cycleway detour, but can recommend a much shorter low-speed road', () => {
    const bike = candidate('bike', 1100, [{ length: 1, use: 'cycleway', surface: 'paved' }]);
    const road = candidate('road', 1000, [{ length: 1, use: 'road', speed_limit: 30, surface: 'paved' }]);
    expect(rankCandidates([road, bike], 'recommended')[0]?.id).toBe('bike');
    expect(rankCandidates([road, { ...bike, distanceMeters: 3000 }], 'recommended')[0]?.id).toBe('road');
    expect(rankCandidates([road, { ...bike, distanceMeters: 3000 }], 'recommended', 'safer')[0]?.id).toBe('bike');
    expect(rankCandidates([road], 'recommended')[0]?.recommendationReason).toContain('통행량은 미확인');
  });
  it('keeps a dangerous walking road behind a separated footway even with a large detour', () => {
    const safe = { ...candidate('footway', 7000, [{ length: 7, use: 'footway', surface: 'paved' }]), travelMode: 'walk' as const };
    const dangerous = { ...candidate('shoulder', 1000, [{ length: 1, use: 'road', speed_limit: 80, surface: 'paved' }]), travelMode: 'walk' as const };
    expect(rankCandidates([dangerous, safe], 'walk')[0]?.id).toBe('footway');
    expect(rankCandidates([dangerous], 'walk')[0]?.roadSafety?.level).toBe('high_risk');
  });
  it('does not recommend a fast road over a known cycleway, even when roads are preferred', () => {
    const bike = candidate('bike', 1500, [{ length: 1, use: 'cycleway', surface: 'paved' }]);
    const road = candidate('road', 1000, [{ length: 1, use: 'road', speed_limit: 80, surface: 'paved' }]);
    expect(rankCandidates([road, bike], 'road')[0]?.id).toBe('bike');
  });
});
