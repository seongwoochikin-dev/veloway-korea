import type { RouteCandidate, RoutingProvider } from '@veloway/domain';
import { describe, expect, it, vi } from 'vitest';
import { buildServer } from './server.js';

const result: RouteCandidate = {
  id: 'route-1',
  geometry: { type: 'LineString', coordinates: [[126.978, 37.5665], [127.0, 37.57]] },
  distanceMeters: 2300,
  durationSeconds: 600,
  ascentMeters: 30,
  pavedRatio: null,
  cyclewayRatio: null,
  safetyScore: 70,
  dataConfidence: 'low',
  warnings: ['태그 확인 필요'],
  graphVersion: 'test',
};

const config = {
  PORT: 4100,
  HOST: '127.0.0.1',
  VALHALLA_URL: 'http://localhost:8002',
  SUPABASE_URL: undefined,
  AUTH_REQUIRED: false,
  ALLOWED_ORIGINS: 'http://localhost:8081',
  GRAPH_VERSION: 'test',
  NAVER_GEOCODING_URL: 'https://maps.example.test/geocode',
};

describe('routing gateway', () => {
  it('rejects unauthenticated route and search requests when auth is required', async () => {
    const protectedConfig = {
      ...config,
      AUTH_REQUIRED: true,
      SUPABASE_URL: 'https://project.supabase.co',
      SUPABASE_JWKS_URL: 'https://project.supabase.co/auth/v1/.well-known/jwks.json',
    };
    const app = buildServer(protectedConfig, { route: vi.fn() }, { search: vi.fn() });
    const [routeResponse, searchResponse] = await Promise.all([
      app.inject({ method: 'POST', url: '/v1/routes', payload: {} }),
      app.inject({ method: 'GET', url: '/v1/search?q=서울' }),
    ]);
    expect(routeResponse.statusCode).toBe(401);
    expect(searchResponse.statusCode).toBe(401);
    await app.close();
  });

  it('validates and returns normalized route candidates', async () => {
    const route = vi.fn().mockResolvedValue([result]);
    const app = buildServer(config, { route } satisfies RoutingProvider);
    const response = await app.inject({
      method: 'POST',
      url: '/v1/routes',
      payload: {
        waypoints: [
          { latitude: 37.5665, longitude: 126.978 },
          { latitude: 37.57, longitude: 127 },
        ],
        preset: 'safer',
        alternatives: 3,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().candidates).toEqual([result]);
    expect(route).toHaveBeenCalledOnce();
    await app.close();
  });

  it('rejects a single waypoint before calling the provider', async () => {
    const route = vi.fn();
    const app = buildServer(config, { route } satisfies RoutingProvider);
    const response = await app.inject({
      method: 'POST',
      url: '/v1/routes',
      payload: { waypoints: [{ latitude: 37.5, longitude: 127 }], preset: 'balanced' },
    });
    expect(response.statusCode).toBe(400);
    expect(route).not.toHaveBeenCalled();
    await app.close();
  });

  it('rate limits by the verified identity boundary', async () => {
    const route = vi.fn().mockResolvedValue([result]);
    const app = buildServer(config, { route } satisfies RoutingProvider);
    const request = {
      method: 'POST' as const,
      url: '/v1/routes',
      payload: {
        waypoints: [
          { latitude: 37.5665, longitude: 126.978 },
          { latitude: 37.57, longitude: 127 },
        ],
        preset: 'balanced',
      },
    };

    const responses = await Promise.all(Array.from({ length: 31 }, () => app.inject(request)));

    expect(responses.filter((response) => response.statusCode === 200)).toHaveLength(30);
    expect(responses.filter((response) => response.statusCode === 429)).toHaveLength(1);
    await app.close();
  });
});
