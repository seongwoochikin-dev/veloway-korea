import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ALLOWED_MODES = new Set(['success', 'no-route', 'timeout', 'malformed']);
export const FIXTURE_GRAPH_VERSION = 'mock:e2e-fixture';
export const FIXTURE_HEALTH = {
  status: 'ok',
  graphVersion: FIXTURE_GRAPH_VERSION,
  routingProvider: 'mock',
};
let mode = 'success';

export function isFixtureMode(value) {
  return ALLOWED_MODES.has(value);
}

export function createFixtureCandidates(body) {
  const waypoints = Array.isArray(body?.waypoints) ? body.waypoints : [];
  if (waypoints.length < 2) return [];
  const coordinates = waypoints.map((point) => [point.longitude, point.latitude]);
  return Array.from({ length: Math.min(Number(body.alternatives) || 1, 3) }, (_, index) => ({
    id: `e2e-${body.preset ?? 'balanced'}-${index + 1}`,
    geometry: { type: 'LineString', coordinates },
    distanceMeters: 10_000 + index * 400,
    durationSeconds: 2_400 + index * 120,
    ascentMeters: 80 + index * 10,
    pavedRatio: 0.95,
    cyclewayRatio: 0.8,
    safetyScore: 88 - index * 2,
    dataConfidence: 'high',
    warnings: [],
    graphVersion: FIXTURE_GRAPH_VERSION,
  }));
}

function writeJson(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

export function createFixtureServer() {
  return http.createServer((request, response) => {
    if (request.method === 'GET' && request.url === '/health') {
      return writeJson(response, 200, FIXTURE_HEALTH);
    }
    const modeMatch = request.method === 'POST' && request.url?.match(/^\/__e2e\/mode\/(success|no-route|timeout|malformed)$/);
    if (modeMatch?.[1]) {
      mode = modeMatch[1];
      return writeJson(response, 200, { mode });
    }
    if (request.method !== 'POST' || request.url !== '/v1/routes') {
      return writeJson(response, 404, { message: 'not found' });
    }
    let raw = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => { raw += chunk; });
    request.on('end', () => {
      let body;
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        return writeJson(response, 400, { message: 'invalid JSON' });
      }
      if (mode === 'timeout') return setTimeout(() => writeJson(response, 200, { candidates: createFixtureCandidates(body) }), 30_000);
      if (mode === 'no-route') return writeJson(response, 200, { candidates: [] });
      if (mode === 'malformed') return writeJson(response, 200, { candidates: 'invalid' });
      return writeJson(response, 200, { candidates: createFixtureCandidates(body) });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4100);
  createFixtureServer().listen(port, '127.0.0.1', () => {
    console.log(`RideKorea E2E routing fixture listening on 127.0.0.1:${port}`);
  });
}
