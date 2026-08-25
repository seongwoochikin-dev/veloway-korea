import { describe, expect, it, vi } from 'vitest';
import {
  GOLDEN_ROUTE_CASES,
  runValhallaSmoke,
  validateRouteResponse,
  validateTraceAttributes,
} from './valhalla-smoke.mjs';

const summary = (length) => ({
  length,
  min_lat: 37.5,
  max_lat: 37.6,
  min_lon: 126.9,
  max_lon: 127.1,
});

describe('Valhalla smoke test', () => {
  it('rejects malformed or empty route responses', () => {
    expect(() => validateRouteResponse({ trip: { summary: { length: 0 }, legs: [] } })).toThrow(/length/);
    expect(() => validateRouteResponse({ trip: { summary: { length: 1 }, legs: [] } })).toThrow(/legs/);
  });

  it('rejects implausible distances and explicit forbidden-road instructions', () => {
    expect(() => validateRouteResponse(
      { trip: { summary: summary(50), legs: [{}] } },
      { lengthRangeKm: [5, 20] },
    )).toThrow(/허용 범위/);
    expect(() => validateRouteResponse({
      trip: {
        summary: summary(10),
        legs: [{ maneuvers: [{ instruction: 'Take the stairs toward the bridge' }] }],
      },
    })).toThrow(/금지 도로/);
  });

  it('rejects routes outside Korea and forbidden graph edges', () => {
    expect(() => validateRouteResponse({
      trip: { summary: { ...summary(10), min_lat: 10 }, legs: [{}] },
    })).toThrow(/대한민국/);
    expect(() => validateTraceAttributes({ edges: [] })).toThrow(/edges/);
    expect(() => validateTraceAttributes({
      edges: [{ road_class: 'residential', use: 'road' }, { road_class: 'motorway', use: 'road' }],
    })).toThrow(/금지 엣지/);
    expect(validateTraceAttributes({
      edges: [{ road_class: 'residential', use: 'cycleway' }],
    })).toBe(1);
  });

  it('defines valid length bounds for every production golden case', () => {
    for (const routeCase of GOLDEN_ROUTE_CASES) {
      expect(routeCase.lengthRangeKm[0]).toBeGreaterThan(0);
      expect(routeCase.lengthRangeKm[1]).toBeGreaterThan(routeCase.lengthRangeKm[0]);
      expect(routeCase.locations).toHaveLength(2);
    }
  });

  it('checks status and validates every configured route', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ version: '3.8.3' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        trip: { summary: summary(12.4), legs: [{ shape: 'encoded-polyline' }] },
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        edges: [{ road_class: 'residential', use: 'cycleway' }],
      })));

    const results = await runValhallaSmoke({
      baseUrl: 'http://valhalla.test/',
      fetchImpl,
      cases: [{
        id: 'fixture',
        name: '테스트 코스',
        lengthRangeKm: [5, 20],
        locations: [{ lat: 37.5, lon: 126.9 }, { lat: 37.6, lon: 127.1 }],
      }],
    });

    expect(results).toEqual([
      expect.objectContaining({ id: 'fixture', length: 12.4, legCount: 1, edgeCount: 1 }),
    ]);
    expect(fetchImpl).toHaveBeenNthCalledWith(
      2,
      'http://valhalla.test/route',
      expect.objectContaining({ method: 'POST' }),
    );
    const routeRequest = JSON.parse(fetchImpl.mock.calls[1][1].body);
    expect(routeRequest).toMatchObject({
      costing: 'bicycle',
      costing_options: { bicycle: { bicycle_type: 'Hybrid', use_hills: 0.5 } },
      units: 'kilometers',
      language: 'en-US',
      directions_type: 'instructions',
    });
    expect(fetchImpl).toHaveBeenNthCalledWith(
      3,
      'http://valhalla.test/trace_attributes',
      expect.objectContaining({ method: 'POST' }),
    );
    const traceRequest = JSON.parse(fetchImpl.mock.calls[2][1].body);
    expect(traceRequest).toMatchObject({
      encoded_polyline: 'encoded-polyline',
      shape_match: 'edge_walk',
      costing: 'bicycle',
      costing_options: { bicycle: { bicycle_type: 'Hybrid', use_hills: 0.5 } },
      filters: {
        action: 'include',
        attributes: ['edge.use', 'edge.road_class'],
      },
    });
  });

  it('surfaces HTTP failures with the response body', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('not ready', { status: 503 }));
    await expect(runValhallaSmoke({ fetchImpl, cases: [] })).rejects.toThrow(/503.*not ready/);
  });
});
