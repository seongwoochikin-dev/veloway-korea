import {
  haversineDistance,
  type Coordinate,
  type RouteCandidate,
  type RouteRequest,
  type RoutingProvider,
} from '@veloway/domain';

const MOCK_WARNING = '개발용 모의 경로입니다. 실제 주행이나 안전 판단에 사용하지 마세요.';
const MOCK_SPEED_METERS_PER_SECOND = 5;
const ALTERNATIVE_OFFSET_DEGREES = 0.0012;

function offsetMidpoint(start: Coordinate, end: Coordinate, alternative: number): Coordinate {
  const latitudeDelta = end.latitude - start.latitude;
  const longitudeDelta = end.longitude - start.longitude;
  const segmentLength = Math.hypot(latitudeDelta, longitudeDelta);
  const direction = alternative % 2 === 1 ? 1 : -1;
  const magnitude = Math.ceil(alternative / 2);
  const offset = alternative === 0 ? 0 : ALTERNATIVE_OFFSET_DEGREES * magnitude * direction;

  if (segmentLength === 0) return start;
  return {
    latitude: (start.latitude + end.latitude) / 2 - (longitudeDelta / segmentLength) * offset,
    longitude: (start.longitude + end.longitude) / 2 + (latitudeDelta / segmentLength) * offset,
  };
}

function createPath(waypoints: readonly Coordinate[], alternative: number): Coordinate[] {
  const path: Coordinate[] = [];
  for (let index = 0; index < waypoints.length - 1; index += 1) {
    const start = waypoints[index];
    const end = waypoints[index + 1];
    if (!start || !end) continue;
    if (index === 0) path.push(start);
    path.push(offsetMidpoint(start, end, alternative), end);
  }
  return path;
}

function pathDistance(path: readonly Coordinate[]): number {
  let distance = 0;
  for (let index = 1; index < path.length; index += 1) {
    const previous = path[index - 1];
    const current = path[index];
    if (previous && current) distance += haversineDistance(previous, current);
  }
  return Math.round(distance);
}

export class MockRoutingProvider implements RoutingProvider {
  private readonly graphVersion: string;

  constructor(graphVersion = 'local') {
    const version = graphVersion.replace(/^mock[:_-]/, '');
    this.graphVersion = `mock:${version || 'local'}`;
  }

  async route(input: RouteRequest, signal?: AbortSignal): Promise<RouteCandidate[]> {
    if (signal?.aborted) throw new Error('경로 요청이 취소되었습니다.');

    return Array.from({ length: input.alternatives }, (_, alternative) => {
      const path = createPath(input.waypoints, alternative);
      const distanceMeters = pathDistance(path);
      return {
        id: `mock-${input.preset}-${input.roadPreference ?? 'recommended'}-${alternative + 1}`,
        travelMode: input.roadPreference === 'walk' ? 'walk' as const : 'bicycle' as const,
        geometry: {
          type: 'LineString' as const,
          coordinates: path.map(({ longitude, latitude }) => [longitude, latitude]),
        },
        distanceMeters,
        durationSeconds: Math.round(distanceMeters / (input.roadPreference === 'walk' ? 4 / 3.6 : MOCK_SPEED_METERS_PER_SECOND)),
        ascentMeters: 0,
        pavedRatio: null,
        cyclewayRatio: null,
        safetyScore: 0,
        dataConfidence: 'low' as const,
        warnings: [MOCK_WARNING],
        graphVersion: this.graphVersion,
      };
    });
  }
}
