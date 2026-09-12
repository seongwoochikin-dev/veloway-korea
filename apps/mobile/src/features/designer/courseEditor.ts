import { haversineDistance, type Coordinate, type RoadPreference, type RouteCandidate, type RoutePreset, type RoutingProvider } from '@veloway/domain';

import { canPersistCandidate } from './routeSafety';

export interface CourseSegment {
  preference: RoadPreference;
  candidates: RouteCandidate[];
  selected: number;
  error?: string;
}

export async function calculateSegments(provider: RoutingProvider, waypoints: Coordinate[], preset: RoutePreset, signal: AbortSignal): Promise<CourseSegment[]> {
  const segments: CourseSegment[] = [];
  // Bound gateway/Valhalla load and allow edits to cancel the entire calculation.
  for (let index = 0; index < waypoints.length - 1; index += 1) {
    if (signal.aborted) throw new Error('경로 계산이 취소되었습니다.');
    try {
      const candidates = await provider.route({ waypoints: waypoints.slice(index, index + 2), preset, alternatives: 3, roadPreference: 'recommended' }, signal);
      if (signal.aborted) throw new Error('경로 계산이 취소되었습니다.');
      if (!candidates.length) throw new Error(`${index + 1}구간의 경로를 찾지 못했습니다. 지점을 조정해 주세요.`);
      segments.push({ preference: 'recommended', candidates, selected: 0 });
    } catch (error) {
      if (signal.aborted || index === 0) throw error;
      // Keep completed choices. Do not keep hitting a failed/rate-limited server.
      for (let pending = index; pending < waypoints.length - 1; pending += 1) {
        segments.push({ preference: 'recommended', candidates: [], selected: 0,
          error: pending === index && error instanceof Error ? error.message : '이 구간은 계산 대기 중입니다.' });
      }
      break;
    }
  }
  return segments;
}

export function editWaypoint(waypoints: Coordinate[], coordinate: Coordinate, selected: number | null, insertAfter: number | null): Coordinate[] {
  if (insertAfter !== null) {
    if (waypoints.length >= 12 || insertAfter < 0 || insertAfter >= waypoints.length - 1) return waypoints;
    return [...waypoints.slice(0, insertAfter + 1), coordinate, ...waypoints.slice(insertAfter + 1)];
  }
  if (selected !== null && waypoints[selected]) return waypoints.map((point, index) => index === selected ? coordinate : point);
  return waypoints.length >= 12 ? waypoints : [...waypoints, coordinate];
}

export async function recalculateSegment(provider: RoutingProvider, waypoints: Coordinate[], preset: RoutePreset, index: number, preference: RoadPreference, signal: AbortSignal): Promise<CourseSegment> {
  if (signal.aborted) throw new Error('경로 계산이 취소되었습니다.');
  if (index < 0 || index >= waypoints.length - 1) throw new Error('계산할 구간이 없습니다.');
  const candidates = await provider.route({ waypoints: waypoints.slice(index, index + 2), preset, alternatives: 3, roadPreference: preference }, signal);
  if (signal.aborted) throw new Error('경로 계산이 취소되었습니다.');
  if (!candidates.length) throw new Error('이 조건으로 경로를 찾지 못했습니다. 다른 도로 유형을 선택해 주세요.');
  return { preference, candidates, selected: 0 };
}

function courseId(ids: string[]): string {
  // Stable bounded identifier for an ephemeral GPX cache, not a database identity.
  // Non-cryptographic collisions are possible; full provider IDs stay in segments[].
  let hash = 2166136261;
  let secondHash = 5381;
  for (const character of ids.join('|')) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
    secondHash = Math.imul(secondHash, 33) ^ character.charCodeAt(0);
  }
  return `course-${(hash >>> 0).toString(16)}-${(secondHash >>> 0).toString(16)}`;
}

export class CourseConnectionError extends Error {
  constructor(readonly waypointIndex: number) {
    super(`${waypointIndex}·${waypointIndex + 1}구간 연결점이 다릅니다. 경유점을 연결 가능한 교차로로 옮기거나 다른 대안을 선택해 주세요.`);
  }
}

export function composeCourse(segments: CourseSegment[]): RouteCandidate | null {
  if (!segments.length || segments.some((segment) => segment.error)) return null;
  const parts = segments.map((segment) => segment.candidates[segment.selected]);
  if (parts.some((part) => !part)) throw new Error('모든 구간의 경로를 선택해 주세요.');
  const routes = parts as RouteCandidate[];
  const geometry: RouteCandidate['geometry'] = { type: 'LineString', coordinates: [] };
  for (const [index, route] of routes.entries()) {
    const previous = geometry.coordinates.at(-1);
    const start = route.geometry.coordinates[0];
    if (previous && start && haversineDistance({ longitude: previous[0], latitude: previous[1] }, { longitude: start[0], latitude: start[1] }) > 1) {
      // Never invent a straight connector across a barrier or parallel carriageway.
      throw new CourseConnectionError(index);
    }
    geometry.coordinates.push(...(previous && start && previous[0] === start[0] && previous[1] === start[1] ? route.geometry.coordinates.slice(1) : route.geometry.coordinates));
  }
  const distanceMeters = routes.reduce((sum, route) => sum + route.distanceMeters, 0);
  const weighted = (key: 'cyclewayRatio' | 'pavedRatio') => routes.some((route) => route[key] === null) || !distanceMeters
    ? null : routes.reduce((sum, route) => sum + (route[key] ?? 0) * route.distanceMeters, 0) / distanceMeters;
  return {
    id: courseId(routes.map((route) => route.id)),
    geometry, distanceMeters,
    durationSeconds: routes.reduce((sum, route) => sum + route.durationSeconds, 0),
    ascentMeters: routes.reduce((sum, route) => sum + route.ascentMeters, 0),
    pavedRatio: weighted('pavedRatio'), cyclewayRatio: weighted('cyclewayRatio'),
    safetyModelVersion: routes.every((route) => route.safetyModelVersion === 'road-risk-v1') ? 'road-risk-v1:weakest-segment' : 'mixed-or-legacy',
    safetyScore: Math.min(...routes.map((route) => route.safetyScore)),
    dataConfidence: routes.some((route) => route.dataConfidence === 'low') ? 'low' : routes.some((route) => route.dataConfidence === 'medium') ? 'medium' : 'high',
    warnings: [...new Set(routes.flatMap((route, index) => route.warnings.map((warning) => `${index + 1}구간: ${warning}`)))],
    graphVersion: routes.find((route) => route.graphVersion.startsWith('mock:'))?.graphVersion ?? routes[0]!.graphVersion,
    segments: segments.map((segment, index) => ({ fromWaypointIndex: index, preference: segment.preference, candidateId: routes[index]!.id, travelMode: routes[index]!.travelMode ?? 'bicycle', graphVersion: routes[index]!.graphVersion })),
  };
}

export function courseRiskSummary(segments: CourseSegment[]): string[] {
  const groups: Record<string, number[]> = { '우회 권장': [], '자료 부족': [], '주의': [] };
  for (const [index, segment] of segments.entries()) {
    const candidate = segment.candidates[segment.selected];
    if (!candidate) continue;
    const level = candidate.roadSafety?.level;
    const label = level === 'high_risk' ? '우회 권장' : !level || level === 'unknown' ? '자료 부족' : level === 'caution' || candidate.warnings.length > 0 ? '주의' : null;
    if (label) groups[label]!.push(index + 1);
  }
  return Object.entries(groups).filter(([, indices]) => indices.length).map(([label, indices]) => `${label}: ${indices.join(', ')}구간`);
}

// Shared render state for both persistent actions; a failed join never leaves a stale course enabled.
export function courseActionState(segments: CourseSegment[], loading: boolean, e2eFixtureEnabled = false) {
  let candidate: RouteCandidate | null = null;
  let connectionError = '';
  let repairWaypoint: number | null = null;
  try { candidate = composeCourse(segments); }
  catch (error) {
    connectionError = error instanceof Error ? error.message : '구간 연결을 확인해 주세요.';
    repairWaypoint = error instanceof CourseConnectionError ? error.waypointIndex : null;
  }
  return {
    candidate, connectionError, repairWaypoint,
    courseUnavailable: loading || !candidate,
    selectedMockIsBlocked: candidate ? !canPersistCandidate(candidate, e2eFixtureEnabled) : false,
  };
}
