import { describe, expect, it, vi } from 'vitest';
import { routeCandidateSchema, serializeGpx, type RouteCandidate } from '@veloway/domain';
import { calculateSegments, courseActionState, composeCourse, courseRiskSummary, CourseConnectionError, editWaypoint, recalculateSegment, type CourseSegment } from './courseEditor';
import { canPersistCandidate } from './routeSafety';
import { buildSaveRoutePayload, createGpxCacheFilename } from './routeSave';

function route(id: string, coordinates: [number, number][], extra: Partial<RouteCandidate> = {}): RouteCandidate {
  return { id, geometry: { type: 'LineString', coordinates }, distanceMeters: 1000, durationSeconds: 200, ascentMeters: 10, pavedRatio: 1, cyclewayRatio: 0.8, safetyScore: 70, dataConfidence: 'medium', warnings: [], graphVersion: 'test', ...extra };
}
const first = route('first', [[127, 37], [127.01, 37.01]]);
const second = route('second', [[127.01, 37.01], [127.02, 37.02]]);
const segments = (): CourseSegment[] => [{ preference: 'cycleway', candidates: [first], selected: 0 }, { preference: 'road', candidates: [second], selected: 0 }];

describe('course editing', () => {
  it('joins selected legs in order without duplicating their boundary and sums stats', () => {
    const result = composeCourse(segments())!;
    expect(result.geometry.coordinates).toEqual([[127, 37], [127.01, 37.01], [127.02, 37.02]]);
    expect(result).toMatchObject({ distanceMeters: 2000, durationSeconds: 400, ascentMeters: 20 });
    expect(routeCandidateSchema.safeParse(result).success).toBe(true);
  });
  it('changing one alternative preserves other legs and exports/saves the edited whole course', () => {
    const edited = segments();
    const alternative = route('walk', [[127.01, 37.01], [127.015, 37.02], [127.02, 37.02]], { travelMode: 'walk', durationSeconds: 1000, warnings: ['하차'], cyclewayRatio: null });
    edited[1] = { preference: 'walk', candidates: [second, alternative], selected: 1 };
    const result = composeCourse(edited)!;
    expect(result.geometry.coordinates.slice(0, 2)).toEqual(first.geometry.coordinates);
    expect(result.durationSeconds).toBe(1200);
    expect(result.cyclewayRatio).toBeNull();
    expect(result.warnings).toEqual(['2구간: 하차']);
    expect(result.segments?.[1]).toMatchObject({ preference: 'walk', candidateId: 'walk', travelMode: 'walk' });
    expect(serializeGpx('코스', result)).toContain('lon="127.015"');
    expect(serializeGpx('코스', result)).toContain('<desc>2구간: 하차');
    const payload = buildSaveRoutePayload({ candidate: result, waypoints: [], preset: 'balanced', form: { name: '코스', description: '', tags: [], difficulty: 'easy', visibility: 'private' } });
    expect(payload.geometry).toEqual(result.geometry);
    expect(payload.stats.segments).toEqual(result.segments);
  });
  it('refuses to fabricate connectors between differently snapped legs', () => {
    const edited = segments();
    edited[1]!.candidates = [route('disconnected', [[127.011, 37.01], [127.02, 37.02]])];
    expect(() => composeCourse(edited)).toThrow('연결점이 다릅니다');
  });
  it('retains mock blocking and worst-leg confidence and score', () => {
    const edited = segments();
    edited[1]!.candidates = [{ ...second, graphVersion: 'mock:test', dataConfidence: 'low', safetyScore: 0 }];
    const result = composeCourse(edited)!;
    expect(canPersistCandidate(result)).toBe(false);
    expect(result.dataConfidence).toBe('low');
    expect(result.safetyScore).toBe(0);
  });
  it('returns no course when empty and rejects incomplete selections', () => {
    expect(composeCourse([])).toBeNull();
    expect(() => composeCourse([{ preference: 'road', candidates: [], selected: 0 }])).toThrow();
  });
  it('requests ordered waypoint pairs and stops if a segment has no path', async () => {
    const waypoints = [{ latitude: 37, longitude: 127 }, { latitude: 37.01, longitude: 127.01 }, { latitude: 37.02, longitude: 127.02 }];
    const request = vi.fn().mockResolvedValueOnce([first]).mockResolvedValueOnce([second]);
    expect(await calculateSegments({ route: request }, waypoints, 'safer', new AbortController().signal)).toHaveLength(2);
    expect(request.mock.calls[0]?.[0].waypoints).toEqual(waypoints.slice(0, 2));
    expect(request.mock.calls[1]?.[0].waypoints).toEqual(waypoints.slice(1));
    await expect(calculateSegments({ route: vi.fn().mockResolvedValue([]) }, waypoints, 'balanced', new AbortController().signal)).rejects.toThrow('1구간');
  });
  it('discards a late response and never starts the next segment after cancellation', async () => {
    const controller = new AbortController();
    const request = vi.fn().mockImplementation(async () => { controller.abort(); return [first]; });
    await expect(calculateSegments({ route: request }, [{ latitude: 37, longitude: 127 }, { latitude: 37.01, longitude: 127.01 }, { latitude: 37.02, longitude: 127.02 }], 'balanced', controller.signal)).rejects.toThrow();
    expect(request).toHaveBeenCalledOnce();
  });
});

describe('mobile segment operations and boundaries', () => {
  const waypoints = [{ latitude: 37, longitude: 127 }, { latitude: 37.01, longitude: 127.01 }, { latitude: 37.02, longitude: 127.02 }];
  it('works with the React Native AbortSignal API without throwIfAborted', async () => {
    const nativeSignal = { aborted: false } as AbortSignal;
    const request = vi.fn().mockResolvedValue([first]);
    expect(await calculateSegments({ route: request }, waypoints, 'balanced', nativeSignal)).toHaveLength(2);
    expect(await recalculateSegment({ route: request }, waypoints, 'balanced', 1, 'road', nativeSignal)).toMatchObject({ preference: 'road', selected: 0 });
    expect(request.mock.calls.at(-1)).toEqual([{ waypoints: waypoints.slice(1), preset: 'balanced', alternatives: 3, roadPreference: 'road' }, nativeSignal]);
  });
  it('recalculates only the selected pair and preserves the other leg object', async () => {
    const original = segments();
    const request = vi.fn().mockResolvedValue([{ ...second, travelMode: 'walk' }]);
    const changed = await recalculateSegment({ route: request }, waypoints, 'safer', 1, 'walk', { aborted: false } as AbortSignal);
    const next = original.map((segment, index) => index === 1 ? changed : segment);
    expect(next[0]).toBe(original[0]);
    expect(composeCourse(next)?.segments?.[1]?.travelMode).toBe('walk');
    expect(request).toHaveBeenCalledOnce();
  });
  it('rejects missing paths, invalid segments and both early/late cancellations', async () => {
    const provider = { route: vi.fn().mockResolvedValue([]) };
    await expect(recalculateSegment(provider, waypoints, 'balanced', 0, 'road', { aborted: false } as AbortSignal)).rejects.toThrow('경로를 찾지');
    for (const index of [-1, 2]) await expect(recalculateSegment(provider, waypoints, 'balanced', index, 'road', { aborted: false } as AbortSignal)).rejects.toThrow('구간이 없습니다');
    await expect(recalculateSegment(provider, waypoints, 'balanced', 0, 'road', { aborted: true } as AbortSignal)).rejects.toThrow('취소');
    await expect(calculateSegments(provider, waypoints, 'balanced', { aborted: true } as AbortSignal)).rejects.toThrow('취소');
    const nativeSignal = { aborted: false } as AbortSignal;
    await expect(recalculateSegment({ route: async () => { Object.assign(nativeSignal, { aborted: true }); return [first]; } }, waypoints, 'balanced', 0, 'road', nativeSignal)).rejects.toThrow('취소');
  });
  it('inserts before the destination, moves a selected point, and caps the waypoint count', () => {
    const point = { latitude: 37.005, longitude: 127.005 };
    expect(editWaypoint(waypoints, point, null, 0)).toEqual([waypoints[0], point, waypoints[1], waypoints[2]]);
    expect(editWaypoint(waypoints, point, 1, null)).toEqual([waypoints[0], point, waypoints[2]]);
    expect(editWaypoint(waypoints, point, null, null).at(-1)).toEqual(point);
    const twelve = Array.from({ length: 12 }, () => point);
    expect(editWaypoint(twelve, point, null, 0)).toBe(twelve);
    expect(editWaypoint(twelve, point, null, null)).toBe(twelve);
    expect(editWaypoint(waypoints, point, null, -1)).toBe(waypoints);
    expect(editWaypoint(waypoints, point, null, 2)).toBe(waypoints);
  });
  it('bounds the composed ID and GPX filename for eleven segments and keeps provenance', () => {
    const parts = Array.from({ length: 11 }, (_, index): CourseSegment => ({ preference: 'cycleway', selected: 0, candidates: [route(`bike-${String(index).repeat(16)}`, [[127 + index / 100, 37], [127 + (index + 1) / 100, 37]], { graphVersion: `graph-${index}` })] }));
    const result = composeCourse(parts)!;
    expect(result.id.length).toBeLessThan(64);
    expect(createGpxCacheFilename(result.id).length).toBeLessThan(100);
    expect(result.segments?.at(-1)?.graphVersion).toBe('graph-10');
  });
});

it('retains completed segments and retries only the failed segment after a late failure', async () => {
  const points = Array.from({ length: 12 }, (_, i) => ({ latitude: 37 + i / 100, longitude: 127 }));
  const request = vi.fn().mockResolvedValue([first]);
  request.mockImplementation(async () => { if (request.mock.calls.length === 8) throw new Error('HTTP 429'); return [first]; });
  const result = await calculateSegments({ route: request }, points, 'balanced', { aborted: false } as AbortSignal);
  expect(result).toHaveLength(11);
  expect(result.slice(0, 7).every((segment) => segment.candidates[0] === first)).toBe(true);
  expect(result[7]?.error).toBe('HTTP 429');
  expect(result[10]?.error).toContain('대기');
  expect(request).toHaveBeenCalledTimes(8);
  const retry = await recalculateSegment({ route: request }, points, 'balanced', 7, 'cycleway', { aborted: false } as AbortSignal);
  expect(retry.error).toBeUndefined();
  expect(request.mock.calls.at(-1)?.[0].waypoints).toEqual(points.slice(7, 9));
});

it('allows composing again when a disconnected alternative is replaced with a connecting one', () => {
  const parts = segments();
  parts[1]!.candidates = [route('bad', [[127.2, 37.1], [127.02, 37.02]]), second];
  expect(() => composeCourse(parts)).toThrow('연결점');
  parts[1]!.selected = 1;
  expect(composeCourse(parts)?.distanceMeters).toBe(2000);
});

it('pins the connection error type and exact waypoint at first and last boundaries', () => {
  for (const boundary of [1, 3]) {
    const parts = Array.from({ length: 4 }, (_, index): CourseSegment => ({ preference: 'recommended', selected: 0, candidates: [route(`r${index}`, [[127 + index / 100, 37], [127 + (index + 1) / 100, 37]])] }));
    parts[boundary]!.candidates[0]!.geometry.coordinates[0] = [128, 37];
    expect(() => composeCourse(parts)).toThrow(CourseConnectionError);
    try { composeCourse(parts); throw new Error('expected connection failure'); }
    catch (error) { expect(error).toBeInstanceOf(CourseConnectionError); expect((error as CourseConnectionError).waypointIndex).toBe(boundary); }
  }
});

it('separates unfinished segments from disconnected geometry', () => {
  const parts = segments();
  parts[1] = { preference: 'road', candidates: [], selected: 0, error: '재계산 필요' };
  expect(composeCourse(parts)).toBeNull();
});

it('surfaces a dangerous non-active segment in the whole-course summary', () => {
  const parts = segments();
  parts[1]!.candidates[0] = { ...second, roadSafety: { level: 'high_risk', roadRatio: 1, sharedPathRatio: 0, maxSpeedLimitKph: 80, speedLimitCoverage: 1, trafficVolume: null, observedVehicleSpeedKph: null, reasons: ['고속 공도'] } };
  expect(courseRiskSummary(parts)).toEqual(['우회 권장: 2구간', '자료 부족: 1구간']);
});

describe('save and share render gate', () => {
  it('allows real low-confidence courses while preserving their uncertainty in the save payload', () => {
    const parts = segments();
    parts[1] = { ...parts[1]!, candidates: [{ ...second, graphVersion: 'local-osm:2026', dataConfidence: 'low', safetyScore: 0 }] };
    const state = courseActionState(parts, false);
    expect(state).toMatchObject({ courseUnavailable: false, selectedMockIsBlocked: false });
    expect(state.candidate?.dataConfidence).toBe('low');
    expect(canPersistCandidate(state.candidate!)).toBe(true);
    expect(serializeGpx('자료 부족 코스', state.candidate!)).toContain('<trkpt');
    const payload = buildSaveRoutePayload({ candidate: state.candidate!, waypoints: [], preset: 'balanced', form: { name: '코스', description: '', tags: [], difficulty: 'easy', visibility: 'private' } });
    expect(payload.geometry).toEqual(state.candidate!.geometry);
  });
  it('blocks a high-confidence mock course solely because of its graph provenance', () => {
    const parts = segments();
    parts[1] = { ...parts[1]!, candidates: [{ ...second, graphVersion: 'mock:test', dataConfidence: 'high', safetyScore: 100 }] };
    expect(courseActionState(parts, false)).toMatchObject({ courseUnavailable: false, selectedMockIsBlocked: true });
  });
  it('enables a connected course and disables actions throughout recalculation', () => {
    expect(courseActionState(segments(), false)).toMatchObject({ courseUnavailable: false, selectedMockIsBlocked: false });
    expect(courseActionState(segments(), true).courseUnavailable).toBe(true);
    expect(courseActionState([], false).courseUnavailable).toBe(true);
  });
  it('disables unfinished and disconnected courses with the repair waypoint retained', () => {
    const parts = segments();
    parts[1] = { ...parts[1]!, error: '대기' };
    expect(courseActionState(parts, false)).toMatchObject({ candidate: null, courseUnavailable: true });
    parts[1] = { preference: 'road', selected: 0, candidates: [route('gap', [[128, 37], [128.01, 37]])] };
    expect(courseActionState(parts, false)).toMatchObject({ candidate: null, courseUnavailable: true, repairWaypoint: 1 });
  });
  it('blocks mock legs unless the existing explicit E2E fixture policy permits them', () => {
    const parts = segments();
    parts[1] = { ...parts[1]!, candidates: [{ ...second, graphVersion: 'mock:test' }] };
    expect(courseActionState(parts, false).selectedMockIsBlocked).toBe(true);
    expect(courseActionState(parts, false, true).selectedMockIsBlocked).toBe(false);
  });
});
