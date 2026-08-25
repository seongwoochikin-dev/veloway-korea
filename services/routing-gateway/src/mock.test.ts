import { routeResponseSchema, type RouteRequest } from '@veloway/domain';
import { describe, expect, it } from 'vitest';
import { MockRoutingProvider } from './mock.js';

const request: RouteRequest = {
  waypoints: [
    { latitude: 37.528, longitude: 126.932 },
    { latitude: 37.526, longitude: 127.02 },
  ],
  preset: 'balanced',
  alternatives: 3,
};

describe('MockRoutingProvider', () => {
  it('returns the requested number of schema-valid, visibly distinct candidates', async () => {
    const candidates = await new MockRoutingProvider().route(request);

    expect(() => routeResponseSchema.parse({ candidates })).not.toThrow();
    expect(candidates).toHaveLength(3);
    expect(new Set(candidates.map((candidate) => JSON.stringify(candidate.geometry))).size).toBe(3);
  });

  it('keeps every candidate anchored to the requested start and destination', async () => {
    const candidates = await new MockRoutingProvider().route(request);
    const expectedStart = [request.waypoints[0]?.longitude, request.waypoints[0]?.latitude];
    const expectedEnd = [request.waypoints[1]?.longitude, request.waypoints[1]?.latitude];

    for (const candidate of candidates) {
      expect(candidate.geometry.coordinates[0]).toEqual(expectedStart);
      expect(candidate.geometry.coordinates.at(-1)).toEqual(expectedEnd);
      expect(candidate.dataConfidence).toBe('low');
      expect(candidate.safetyScore).toBe(0);
      expect(candidate.warnings[0]).toContain('개발용');
    }
  });

  it('does not claim real routing when the request was already cancelled', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(new MockRoutingProvider().route(request, controller.signal)).rejects.toThrow('취소');
  });

  it('forces the mock marker even when an arbitrary graph version is injected', async () => {
    const [candidate] = await new MockRoutingProvider('2026-08-25-osm').route({
      ...request,
      alternatives: 1,
    });

    expect(candidate?.graphVersion).toBe('mock:2026-08-25-osm');
  });
});
