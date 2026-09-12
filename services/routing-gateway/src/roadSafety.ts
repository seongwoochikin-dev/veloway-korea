import type { RoadSafety, RouteCandidate, RouteRequest } from '@veloway/domain';

export interface ValhallaEdge {
  length?: number;
  surface?: string;
  unpaved?: boolean;
  cycle_lane?: string;
  bicycle_network?: number;
  use?: string;
  road_class?: string;
  tunnel?: boolean;
  speed_limit?: number;
  lane_count?: number;
}

export interface EdgeMetrics {
  pavedRatio: number | null;
  cyclewayRatio: number | null;
  safetyScore: number;
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
  roadSafety: RoadSafety;
}
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const lengthOf = (edge: ValhallaEdge) => Number.isFinite(edge.length) ? Math.max(0, edge.length ?? 0) : 0;

// A relative, conservative heuristic, not a calibrated crash probability.
// Bicycle network membership and shared lanes do not imply protected infrastructure.
export function analyzeEdges(edges: readonly ValhallaEdge[], _preset?: RouteRequest['preset']): EdgeMetrics {
  const total = edges.reduce((sum, edge) => sum + lengthOf(edge), 0);
  let surface = 0, paved = 0, cycle = 0, shared = 0, road = 0, knownSpeed = 0, knownUse = 0, risk = 0;
  let maxSpeed: number | null = null;
  let highRisk = false, tunnels = false, steps = false, wideRoad = false, arterial = false;
  for (const edge of edges) {
    const length = lengthOf(edge);
    if (!length) continue;
    if (edge.surface) {
      surface += length;
      if (edge.surface.startsWith('paved') && !edge.unpaved) paved += length;
    }
    const separated = edge.use === 'cycleway' || edge.cycle_lane === 'separated';
    const path = ['footway', 'path', 'pedestrian'].includes(edge.use ?? '');
    const bikeLane = edge.cycle_lane === 'dedicated';
    if (edge.use || edge.road_class) knownUse += length;
    if (separated || bikeLane) cycle += length;
    if (path) shared += length;
    if (edge.use === 'steps') steps = true;
    if (edge.tunnel) tunnels = true;
    if (!separated && !path) {
      road += length;
      const limit = edge.speed_limit;
      const validSpeed = typeof limit === 'number' && Number.isFinite(limit) && limit > 0 && limit < 255;
      if (validSpeed) { knownSpeed += length; maxSpeed = Math.max(maxSpeed ?? 0, limit); }
      const major = ['motorway', 'trunk', 'primary'].includes(edge.road_class ?? '');
      const wide = (edge.lane_count ?? 0) >= 4;
      arterial ||= major;
      wideRoad ||= wide;
      // Even a short high-speed section must remain visible; averages must not hide it.
      highRisk ||= (validSpeed && limit >= 60) || major || wide || edge.speed_limit === 255;
      risk += length * ((validSpeed ? limit >= 60 ? 0.95 : limit >= 40 ? 0.65 : 0.3 : 0.65)
        + (major ? 0.2 : 0) + (wide ? 0.15 : 0) - (bikeLane ? 0.1 : 0));
    } else { risk += length * (path ? 0.2 : 0.05); }
  }
  const coverage = total > 0 ? knownUse / total : 0;
  const reasons = [
    ...(coverage < 0.95 ? ['도로 종류 데이터가 누락된 구간이 있습니다.'] : []),
    ...(road > 0 ? ['차량 통행량·실제 차량 주행속도 미확인: 도로 태그 기반 추정입니다.'] : []),
    ...(road > knownSpeed ? ['제한속도가 없는 공도 구간은 보수적으로 평가했습니다.'] : []),
    ...(maxSpeed !== null ? [`공도에서 확인된 최고 제한속도 ${maxSpeed} km/h (실제 차량 속도 아님)`] : []),
    ...(arterial ? ['간선도로가 포함되어 차량과의 충돌 위험에 주의해야 합니다.'] : []),
    ...(wideRoad ? ['4차로 이상 공도가 포함됩니다.'] : []),
    ...(highRisk ? ['고속·간선·다차로 공도가 있어 우회를 권합니다.'] : []),
    ...(tunnels ? ['터널 구간의 시야와 통행 공간을 확인하세요.'] : []),
    ...(shared > 0 ? ['보행자와 공유하는 길에서는 감속하고 현장 통행 표지를 확인하세요.'] : []),
    ...(steps ? ['계단 구간이 포함되어 자전거를 들고 이동해야 할 수 있습니다.'] : []),
  ];
  const level: RoadSafety['level'] = highRisk ? 'high_risk' : coverage < 0.95 || road > knownSpeed ? 'unknown' : road > 0 || shared > 0 || steps || tunnels ? 'caution' : 'lower_risk';
  const warnings = [...reasons, ...(total === 0 ? ['도로 속성 데이터를 가져오지 못했습니다.'] : []), ...(surface < total * 0.8 ? ['노면 태그가 없는 구간이 포함됩니다.'] : [])];
  return {
    pavedRatio: surface > 0 ? paved / surface : null,
    cyclewayRatio: coverage >= 0.95 && total > 0 ? cycle / total : null,
    safetyScore: Math.round(Math.max(0, Math.min(level === 'unknown' ? 50 : highRisk ? 45 : 100, total ? 100 * (1 - clamp(risk / total)) - (tunnels ? 10 : 0) - (steps ? 15 : 0) : 0))),
    confidence: coverage < 0.95 || road > knownSpeed || surface < total * 0.8 || total === 0 ? 'low' : road > 0 ? 'medium' : 'high',
    warnings,
    roadSafety: {
      level, roadRatio: total && coverage >= 0.95 ? road / total : null, sharedPathRatio: total && coverage >= 0.95 ? shared / total : null,
      maxSpeedLimitKph: maxSpeed, speedLimitCoverage: road > 0 ? knownSpeed / road : 0,
      trafficVolume: null, observedVehicleSpeedKph: null, reasons,
    },
  };
}

export function rankCandidates(candidates: RouteCandidate[], preference: RouteRequest['roadPreference'], preset: RouteRequest['preset'] = 'balanced'): RouteCandidate[] {
  const shortest = Math.max(1, Math.min(...candidates.map((candidate) => candidate.distanceMeters)));
  const score = (candidate: RouteCandidate) => {
    const safety = candidate.roadSafety;
    const riskPenalty = safety?.level === 'high_risk' ? 120 : safety?.level === 'unknown' || !safety ? 55 : 0;
    const roadPreference = preference === 'road' ? (safety?.roadRatio ?? 0) * 30 : (candidate.cyclewayRatio ?? 0) * (preference === 'cycleway' ? 80 : preset === 'safer' ? 65 : 35);
    return candidate.safetyScore * 0.5 + roadPreference - riskPenalty * (preset === 'safer' ? 1.5 : 1) - Math.min(5, candidate.distanceMeters / shortest - 1) * (preset === 'safer' ? 20 : 40);
  };
  return [...candidates].sort((a, b) => Number(a.roadSafety?.level === 'high_risk') - Number(b.roadSafety?.level === 'high_risk') || score(b) - score(a)).map((candidate) => ({
    ...candidate,
    recommendationReason: candidate.roadSafety?.level === 'high_risk' ? '위험 요인이 있는 대안입니다. 다른 구간이나 우회를 검토하세요.'
      : preference === 'walk' ? '자전거를 끌고 걷는 보행 경로입니다.'
      : candidate.roadSafety?.level === 'unknown' || !candidate.roadSafety ? '안전 데이터가 부족한 후보입니다. 현장 확인이 필요합니다.'
      : (candidate.cyclewayRatio ?? 0) >= 0.5 ? '자전거도로 비중과 우회 거리를 함께 고려한 후보입니다.'
      : '공도 위험 요인과 우회 거리를 비교한 후보입니다. 차량 통행량은 미확인입니다.',
  }));
}
