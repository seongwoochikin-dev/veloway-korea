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

export interface ValhallaEdge {
  length?: number;
  surface?: string;
  unpaved?: boolean;
  cycle_lane?: string;
  bicycle_network?: number;
  use?: string;
  road_class?: string;
  tunnel?: boolean;
}

interface TraceAttributesResponse {
  edges?: ValhallaEdge[];
}

export interface EdgeMetrics {
  pavedRatio: number | null;
  cyclewayRatio: number | null;
  safetyScore: number;
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
}

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value));

function candidateId(coordinates: Coordinate[]): string {
  return createHash('sha256')
    .update(JSON.stringify(coordinates))
    .digest('hex')
    .slice(0, 16);
}

export function analyzeEdges(edges: readonly ValhallaEdge[], preset: RouteRequest['preset']): EdgeMetrics {
  const total = edges.reduce((sum, edge) => sum + Math.max(0, edge.length ?? 0), 0);
  if (total <= 0) {
    return {
      pavedRatio: null,
      cyclewayRatio: null,
      safetyScore: 50,
      confidence: 'low',
      warnings: ['도로 속성 데이터를 가져오지 못했습니다.'],
    };
  }

  let knownSurface = 0;
  let paved = 0;
  let cycleway = 0;
  let risk = 0;
  let steps = 0;
  let tunnels = 0;

  for (const edge of edges) {
    const length = Math.max(0, edge.length ?? 0);
    if (edge.surface) {
      knownSurface += length;
      if (edge.surface.startsWith('paved') && !edge.unpaved) paved += length;
    }
    const hasCycleway = edge.use === 'cycleway' || Boolean(edge.bicycle_network) || (edge.cycle_lane !== undefined && edge.cycle_lane !== 'none');
    if (hasCycleway) cycleway += length;
    if (edge.use === 'steps') steps += length;
    if (edge.tunnel) tunnels += length;
    if (edge.road_class === 'trunk' || edge.road_class === 'primary') risk += length;
    if (edge.road_class === 'residential' || edge.use === 'cycleway') risk -= length * 0.45;
  }

  const coverage = knownSurface / total;
  const pavedRatio = coverage > 0 ? paved / knownSurface : null;
  const cyclewayRatio = cycleway / total;
  const riskRatio = clamp(risk / total, -0.5, 1);
  const presetBonus = preset === 'safer' ? 6 : preset === 'paved' ? 3 : 0;
  const safetyScore = Math.round(clamp(68 + cyclewayRatio * 24 - riskRatio * 28 - (tunnels / total) * 12 + presetBonus, 0, 100));
  const warnings = [
    ...(coverage < 0.8 ? ['노면 태그가 없는 구간이 포함됩니다.'] : []),
    ...(steps > 0 ? ['계단 구간이 포함되어 현장 확인이 필요합니다.'] : []),
    ...(tunnels / total > 0.05 ? ['터널 구간이 포함됩니다.'] : []),
    ...(riskRatio > 0.25 ? ['간선도로 비중이 높아 주의가 필요합니다.'] : []),
  ];

  return {
    pavedRatio,
    cyclewayRatio,
    safetyScore,
    confidence: coverage >= 0.85 ? 'high' : coverage >= 0.5 ? 'medium' : 'low',
    warnings,
  };
}

export class ValhallaProvider implements RoutingProvider {
  constructor(
    private readonly baseUrl: string,
    private readonly graphVersion: string,
    private readonly request: typeof fetch = fetch,
  ) {}

  async route(input: RouteRequest, signal?: AbortSignal): Promise<RouteCandidate[]> {
    const payload = {
      locations: input.waypoints.map(({ latitude: lat, longitude: lon }) => ({ lat, lon, type: 'break' })),
      costing: 'bicycle',
      costing_options: { bicycle: presetToValhallaOptions(input.preset) },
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
    const candidates = await Promise.all(trips.map((trip) => this.normalizeTrip(trip, input, signal)));
    return removeDuplicateCandidates(candidates).slice(0, input.alternatives);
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
      Promise.all(trip.legs.map((leg) => this.fetchEdgeAttributes(leg.shape, signal))),
    ]);
    const metrics = analyzeEdges(edgeGroups.flat(), input.preset);
    const warnings = [...metrics.warnings, ...(elevations.length === 0 ? ['고도 데이터를 가져오지 못했습니다.'] : [])];

    return {
      id: candidateId(coordinates),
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

  private async fetchEdgeAttributes(encodedPolyline: string, signal?: AbortSignal): Promise<ValhallaEdge[]> {
    try {
      const response = await this.request(`${this.baseUrl}/trace_attributes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          encoded_polyline: encodedPolyline,
          shape_match: 'edge_walk',
          costing: 'bicycle',
          filters: {
            action: 'include',
            attributes: [
              'edge.length', 'edge.surface', 'edge.unpaved', 'edge.cycle_lane',
              'edge.bicycle_network', 'edge.use', 'edge.road_class', 'edge.tunnel',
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
