import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const GOLDEN_ROUTE_CASES = [
  {
    id: 'han-river',
    name: '한강 여의도 → 반포',
    lengthRangeKm: [6, 20],
    locations: [{ lat: 37.5258, lon: 126.9243 }, { lat: 37.5120, lon: 127.0051 }],
  },
  {
    id: 'seoul-urban',
    name: '광화문 → 서울숲',
    lengthRangeKm: [5, 20],
    locations: [{ lat: 37.5759, lon: 126.9768 }, { lat: 37.5444, lon: 127.0374 }],
  },
  {
    id: 'namsan-climb',
    name: '남산 순환로 업힐',
    lengthRangeKm: [0.5, 12],
    locations: [{ lat: 37.5609, lon: 126.9863 }, { lat: 37.5512, lon: 126.9882 }],
  },
  {
    id: 'gyeonggi-outer',
    name: '팔당역 → 양평역',
    lengthRangeKm: [18, 45],
    locations: [{ lat: 37.5471, lon: 127.2438 }, { lat: 37.4917, lon: 127.4875 }],
  },
];

const FORBIDDEN_INSTRUCTION = /\b(motorways?|freeways?|stairs?|steps?)\b/i;
const FORBIDDEN_ROAD_CLASSES = new Set(['motorway', 'trunk']);
const FORBIDDEN_USES = new Set(['steps', 'ferry']);
const KOREA_BOUNDS = { minLat: 33, maxLat: 39, minLon: 124, maxLon: 132 };
const BICYCLE_OPTIONS = { bicycle_type: 'Hybrid', use_hills: 0.5 };

export function validateRouteResponse(payload, { lengthRangeKm = [0, Number.POSITIVE_INFINITY] } = {}) {
  const length = payload?.trip?.summary?.length;
  const legs = payload?.trip?.legs;
  if (!Number.isFinite(length) || length <= 0) {
    throw new Error('trip.summary.length가 양수가 아닙니다.');
  }
  if (!Array.isArray(legs) || legs.length === 0) {
    throw new Error('trip.legs가 비어 있습니다.');
  }
  const summary = payload.trip.summary;
  const bounds = [summary.min_lat, summary.max_lat, summary.min_lon, summary.max_lon];
  if (
    !bounds.every(Number.isFinite) ||
    summary.min_lat < KOREA_BOUNDS.minLat || summary.max_lat > KOREA_BOUNDS.maxLat ||
    summary.min_lon < KOREA_BOUNDS.minLon || summary.max_lon > KOREA_BOUNDS.maxLon
  ) {
    throw new Error('경로 경계가 대한민국 검증 범위를 벗어났습니다.');
  }
  const [minimumLength, maximumLength] = lengthRangeKm;
  if (length < minimumLength || length > maximumLength) {
    throw new Error(
      `경로 길이 ${length} km가 허용 범위 ${minimumLength}–${maximumLength} km를 벗어났습니다.`,
    );
  }
  const forbiddenInstruction = legs
    .flatMap((leg) => Array.isArray(leg?.maneuvers) ? leg.maneuvers : [])
    .map((maneuver) => maneuver?.instruction)
    .find((instruction) => typeof instruction === 'string' && FORBIDDEN_INSTRUCTION.test(instruction));
  if (forbiddenInstruction) {
    throw new Error(`금지 도로 가능성이 있는 안내를 발견했습니다: ${forbiddenInstruction}`);
  }
  return { length, legCount: legs.length };
}

export function validateTraceAttributes(payload) {
  if (!Array.isArray(payload?.edges) || payload.edges.length === 0) {
    throw new Error('trace_attributes.edges가 비어 있습니다.');
  }
  const forbidden = payload.edges.find((edge) =>
    FORBIDDEN_ROAD_CLASSES.has(edge?.road_class) || FORBIDDEN_USES.has(edge?.use));
  if (forbidden) {
    throw new Error(
      `금지 엣지를 발견했습니다: road_class=${forbidden.road_class ?? 'unknown'}, ` +
      `use=${forbidden.use ?? 'unknown'}`,
    );
  }
  return payload.edges.length;
}

async function requestJson(url, options, fetchImpl) {
  const response = await fetchImpl(url, {
    ...options,
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

export async function runValhallaSmoke({
  baseUrl = 'http://127.0.0.1:8002',
  fetchImpl = fetch,
  cases = GOLDEN_ROUTE_CASES,
} = {}) {
  const normalizedBaseUrl = baseUrl.replace(/\/$/, '');
  await requestJson(`${normalizedBaseUrl}/status`, {}, fetchImpl);

  const results = [];
  for (const routeCase of cases) {
    const payload = await requestJson(
      `${normalizedBaseUrl}/route`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          locations: routeCase.locations,
          costing: 'bicycle',
          costing_options: { bicycle: BICYCLE_OPTIONS },
          units: 'kilometers',
          directions_type: 'instructions',
          language: 'en-US',
        }),
      },
      fetchImpl,
    );
    const routeMetrics = validateRouteResponse(payload, routeCase);
    let edgeCount = 0;
    for (const leg of payload.trip.legs) {
      if (typeof leg?.shape !== 'string' || leg.shape.length === 0) {
        throw new Error('경로 leg shape가 비어 있습니다.');
      }
      const attributes = await requestJson(
        `${normalizedBaseUrl}/trace_attributes`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            encoded_polyline: leg.shape,
            shape_match: 'edge_walk',
            costing: 'bicycle',
            costing_options: { bicycle: BICYCLE_OPTIONS },
            filters: {
              action: 'include',
              attributes: ['edge.use', 'edge.road_class'],
            },
          }),
        },
        fetchImpl,
      );
      edgeCount += validateTraceAttributes(attributes);
    }
    results.push({ ...routeCase, ...routeMetrics, edgeCount });
  }
  return results;
}

async function main() {
  const baseUrl = process.env.VALHALLA_URL ?? 'http://127.0.0.1:8002';
  console.log(`Valhalla 스모크 테스트: ${baseUrl}`);
  const results = await runValhallaSmoke({ baseUrl });
  for (const result of results) {
    console.log(
      `✓ ${result.name}: ${result.length.toFixed(1)} km, ` +
      `${result.legCount} leg(s), ${result.edgeCount} edge(s)`,
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
