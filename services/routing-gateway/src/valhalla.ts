import {
  calculateAscent,
  removeDuplicateCandidates,
  type Coordinate,
  type RouteCandidate,
  type RouteRequest,
  type RoutingProvider,
} from '@veloway/domain';
import { createHash } from 'node:crypto';
import { decodePolyline } from './polyline.js';
import { presetToValhallaOptions } from './presets.js';
import { analyzeEdges, rankCandidates, type ValhallaEdge } from './roadSafety.js';
import { trafficContextForRoute, type TmsDataset } from './tms.js';

interface ValhallaSummary {
  length: number;
  time: number;
}

interface ValhallaLeg {
  shape: string;
  summary: ValhallaSummary;
}

interface ValhallaTrip {
  legs: ValhallaLeg[];
  summary: ValhallaSummary;
}

interface ValhallaResponse {
  trip: ValhallaTrip;
  alternates?: Array<{ trip: ValhallaTrip }>;
  alternate_paths?: Array<{ trip: ValhallaTrip }>;
}

interface HeightResponse {
  height?: Array<number | null>;
}

export { analyzeEdges } from './roadSafety.js';
export type { ValhallaEdge, EdgeMetrics } from './roadSafety.js';
interface TraceAttributesResponse { edges?: ValhallaEdge[] }
function candidateId(coordinates: Coordinate[]): string {
  return createHash('sha256').update(JSON.stringify(coordinates)).digest('hex').slice(0, 16);
}

export class ValhallaProvider implements RoutingProvider {
  constructor(
    private readonly baseUrl: string,
    private readonly graphVersion: string,
    private readonly request: typeof fetch = fetch,
    private readonly tmsDataset: TmsDataset | null = null,
  ) {}

  async route(input: RouteRequest, signal?: AbortSignal): Promise<RouteCandidate[]> {
    if ((input.roadPreference ?? 'recommended') === 'recommended') {
      // Compare actual cycleway- and road-biased routes even when Valhalla has no alternates.
      const results = await Promise.allSettled(['cycleway', 'road'].map((roadPreference) =>
        this.route({ ...input, roadPreference: roadPreference as 'cycleway' | 'road' }, signal)));
      signal?.throwIfAborted();
      const candidates = results.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
      if (!candidates.length) throw new Error('이 지점 사이에 자전거 경로를 찾지 못했습니다.');
      return removeDuplicateCandidates(rankCandidates(candidates, 'recommended', input.preset)).slice(0, input.alternatives);
    }
    const walking = input.roadPreference === 'walk';
    const payload = {
      locations: input.waypoints.map(({ latitude: lat, longitude: lon }) => ({ lat, lon, type: 'break' })),
      costing: walking ? 'pedestrian' : 'bicycle',
      costing_options: walking
        ? { pedestrian: { walking_speed: 4, walkway_factor: 0.5, sidewalk_factor: 0.5, step_penalty: 600, use_ferry: 0 } }
        : { bicycle: presetToValhallaOptions(input.preset, input.roadPreference) },
      directions_options: { units: 'kilometers' },
      alternates: input.alternatives - 1,
    };

    const response = await this.request(`${this.baseUrl}/route`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Valhalla route failed (${response.status}): ${body.slice(0, 300)}`);
    }

    const body = (await response.json()) as ValhallaResponse;
    const alternateTrips = body.alternates ?? body.alternate_paths ?? [];
    const trips = [body.trip, ...alternateTrips.map(({ trip }) => trip)].slice(
      0,
      input.alternatives,
    );
    const normalized = await Promise.allSettled(trips.map((trip) => this.normalizeTrip(trip, input, signal)));
    signal?.throwIfAborted();
    const candidates = normalized.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
    if (!candidates.length) throw new Error('통행 가능한 경로를 확인하지 못했습니다. 지점이나 도로 유형을 변경해 주세요.');
    return removeDuplicateCandidates(rankCandidates(candidates, input.roadPreference, input.preset)).slice(0, input.alternatives);
  }

  private async normalizeTrip(
    trip: ValhallaTrip,
    input: RouteRequest,
    signal?: AbortSignal,
  ): Promise<RouteCandidate> {
    const coordinates = trip.legs.flatMap((leg, legIndex) => {
      const decoded = decodePolyline(leg.shape);
      return legIndex === 0 ? decoded : decoded.slice(1);
    });
    const [elevations, edgeGroups] = await Promise.all([
      this.fetchElevations(coordinates, signal),
      Promise.all(trip.legs.map((leg) => this.fetchEdgeAttributes(leg.shape, input.roadPreference === 'walk', signal))),
    ]);
    // Conservatively exclude motorway candidates even if a graph has bad access tags.
    if (edgeGroups.some((edges) => edges.some((edge) => edge.road_class === 'motorway'))) {
      throw new Error('자동차전용 고속도로 후보는 제공하지 않습니다.');
    }
    const metrics = analyzeEdges(edgeGroups.flatMap((edges, index) => edges.length ? edges : [{ length: trip.legs[index]?.summary.length }]), input.preset);
    const walking = input.roadPreference === 'walk';
    const warnings = [...(walking ? ['이 구간은 전 구간 하차하여 자전거를 끌고 걷습니다. 보행 경로의 자전거 반입 가능 여부는 현장에서 확인하세요.'] : []), ...metrics.warnings, ...(elevations.length === 0 ? ['고도 데이터를 가져오지 못했습니다.'] : [])];

    return {
      id: `${walking ? 'walk' : 'bike'}-${candidateId(coordinates)}`,
      travelMode: walking ? 'walk' : 'bicycle',
      roadSafety: metrics.roadSafety,
      trafficContext: trafficContextForRoute(this.tmsDataset, coordinates),
      safetyModelVersion: 'road-risk-v1',
      geometry: {
        type: 'LineString',
        coordinates: coordinates.map(({ longitude, latitude }) => [longitude, latitude]),
      },
      distanceMeters: Math.round(trip.summary.length * 1000),
      durationSeconds: Math.round(trip.summary.time),
      ascentMeters: calculateAscent(elevations),
      pavedRatio: metrics.pavedRatio,
      cyclewayRatio: metrics.cyclewayRatio,
      safetyScore: metrics.safetyScore,
      dataConfidence: metrics.confidence,
      warnings,
      graphVersion: this.graphVersion,
    };
  }

  private async fetchElevations(coordinates: Coordinate[], signal?: AbortSignal): Promise<number[]> {
    if (coordinates.length === 0) return [];
    try {
      const response = await this.request(`${this.baseUrl}/height`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          shape: coordinates.map(({ latitude: lat, longitude: lon }) => ({ lat, lon })),
          range: false,
        }),
        signal,
      });
      if (!response.ok) return [];
      const body = (await response.json()) as HeightResponse;
      return (body.height ?? []).filter((value): value is number => typeof value === 'number');
    } catch {
      return [];
    }
  }

  private async fetchEdgeAttributes(encodedPolyline: string, walking: boolean, signal?: AbortSignal): Promise<ValhallaEdge[]> {
    try {
      const response = await this.request(`${this.baseUrl}/trace_attributes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          encoded_polyline: encodedPolyline,
          shape_match: 'edge_walk',
          costing: walking ? 'pedestrian' : 'bicycle',
          directions_options: { units: 'kilometers' },
          filters: {
            action: 'include',
            attributes: [
              'edge.length', 'edge.surface', 'edge.unpaved', 'edge.cycle_lane',
              'edge.use', 'edge.road_class', 'edge.tunnel', 'edge.speed_limit', 'edge.lane_count',
            ],
          },
        }),
        signal,
      });
      if (!response.ok) return [];
      const body = (await response.json()) as TraceAttributesResponse;
      return body.edges ?? [];
    } catch {
      return [];
    }
  }
}
