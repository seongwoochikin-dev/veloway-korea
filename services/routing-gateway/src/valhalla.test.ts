import { describe, expect, it, vi } from 'vitest';
import { analyzeEdges, ValhallaProvider } from './valhalla.js';
import { routeResponseSchema, type RouteRequest } from '@veloway/domain';
import type { TmsDataset } from './tms.js';

describe('Valhalla edge scoring', () => {
  it('weights surface and cycleway ratios by edge length', () => {
    const result = analyzeEdges([
      { length: 8, surface: 'paved_smooth', use: 'cycleway', bicycle_network: 1, road_class: 'residential' },
      { length: 2, surface: 'gravel', unpaved: true, road_class: 'primary' },
    ], 'safer');
    expect(result.pavedRatio).toBeCloseTo(0.8);
    expect(result.cyclewayRatio).toBeCloseTo(0.8);
    expect(result.safetyScore).toBeLessThanOrEqual(45);
    expect(result.roadSafety.level).toBe('high_risk');
    expect(result.confidence).toBe('low');
  });

  it('marks missing attributes as low confidence instead of assuming safety', () => {
    const result = analyzeEdges([{ length: 3 }, { length: 2, use: 'steps' }], 'balanced');
    expect(result.pavedRatio).toBeNull();
    expect(result.confidence).toBe('low');
    expect(result.warnings.join(' ')).toContain('계단');
  });
});


const routeInput: RouteRequest = {
  waypoints: [{ latitude: 37.5, longitude: 127 }, { latitude: 37.51, longitude: 127.01 }],
  preset: 'balanced', alternatives: 3,
};
function encode(points: [number, number][]) {
  let previous = [0, 0];
  return points.map((point) => point.map((n, index) => {
    const value = Math.round(n * 1e6);
    const delta = value - previous[index]!;
    previous[index] = value;
    let remaining = delta < 0 ? ~(delta << 1) : delta << 1;
    let result = '';
    while (remaining >= 0x20) { result += String.fromCharCode((0x20 | (remaining & 0x1f)) + 63); remaining >>>= 5; }
    return result + String.fromCharCode(remaining + 63);
  }).join('')).join('');
}
const shape = encode([[37.5, 127], [37.505, 127.005], [37.51, 127.01]]);
const trip = { legs: [{ shape, summary: { length: 1.5, time: 300 } }], summary: { length: 1.5, time: 300 } };
function service() {
  return vi.fn<typeof fetch>().mockImplementation(async (url) => {
    if (String(url).endsWith('/route')) return Response.json({ trip });
    if (String(url).endsWith('/height')) return Response.json({ height: [10, 15, 10] });
    return Response.json({ edges: [{ length: 1.5, use: 'road', road_class: 'residential', speed_limit: 30, lane_count: 2, surface: 'paved_smooth' }] });
  });
}

describe('Valhalla road preference integration', () => {
  it('returns historical nearby context through the response contract without changing risk scores', async () => {
    const dataset: TmsDataset = {
      schemaVersion: 1, source: 'TMS', year: 2025, sourceSha256: 'a'.repeat(64),
      coordinateMapping: 'XCODE=latitude,YCODE=longitude', metric: 'AADT', unit: 'vehicles/day', scope: 'station_total',
      stations: [{ id: 'test', stationId: '001', roadType: '일반국도', routeNumber: '1', section: 'test',
        aadt: 100000, latitude: 37.505, longitude: 127.005, sourceRow: 2 }],
    };
    const [without] = await new ValhallaProvider('http://engine', 'test', service()).route(routeInput);
    const candidates = await new ValhallaProvider('http://engine', 'test', service(), dataset).route(routeInput);
    const [withTms] = routeResponseSchema.parse({ candidates }).candidates;
    expect(withTms?.trafficContext).toMatchObject({ status: 'nearby_only', year: 2025, stations: [{ aadt: 100000 }] });
    expect(withTms?.roadSafety).toEqual(without?.roadSafety);
    expect(withTms?.safetyScore).toEqual(without?.safetyScore);
    expect(withTms?.dataConfidence).toEqual(without?.dataConfidence);
  });
  it('compares cycleway and road profiles, uses bicycle access, and deduplicates identical geometry', async () => {
    const request = service();
    const result = await new ValhallaProvider('http://engine', 'test', request).route(routeInput);
    const routeCalls = request.mock.calls.filter(([url]) => String(url).endsWith('/route')).map(([, init]) => JSON.parse(String(init?.body)));
    expect(routeCalls.map((payload) => payload.costing)).toEqual(['bicycle', 'bicycle']);
    expect(routeCalls.map((payload) => payload.costing_options.bicycle.use_roads)).toEqual([0, 0.8]);
    expect(routeCalls[0].locations).toHaveLength(2);
    expect(result).toHaveLength(1);
    expect(result[0]?.roadSafety).toMatchObject({ maxSpeedLimitKph: 30, trafficVolume: null, observedVehicleSpeedKph: null });
    expect(routeResponseSchema.safeParse({ candidates: result }).success).toBe(true);
  });
  it('uses pedestrian costing for both route and attributes when walking, and labels dismounting', async () => {
    const request = service();
    const result = await new ValhallaProvider('http://engine', 'test', request).route({ ...routeInput, roadPreference: 'walk' });
    for (const [url, init] of request.mock.calls) {
      if (!String(url).endsWith('/height')) expect(JSON.parse(String(init?.body)).costing).toBe('pedestrian');
    }
    expect(result[0]?.travelMode).toBe('walk');
    expect(result[0]?.roadSafety?.level).toBe('caution');
    expect(result[0]?.warnings.join(' ')).toContain('전 구간 하차');
  });
  it('retains high risk on a walking route instead of masking it with the travel mode', async () => {
    const request = service();
    const original = request.getMockImplementation()!;
    request.mockImplementation(async (...args) => String(args[0]).endsWith('/trace_attributes')
      ? Response.json({ edges: [{ length: 1.5, use: 'road', speed_limit: 80 }] }) : original(...args));
    const [result] = await new ValhallaProvider('http://engine', 'test', request).route({ ...routeInput, roadPreference: 'walk' });
    expect(result?.travelMode).toBe('walk');
    expect(result?.roadSafety?.level).toBe('high_risk');
    expect(result?.recommendationReason).toContain('위험 요인');
  });
  it('does not fabricate safety when attribute extraction fails', async () => {
    const request = service();
    const original = request.getMockImplementation()!;
    request.mockImplementation(async (...args) => String(args[0]).endsWith('/trace_attributes') ? new Response('', { status: 503 }) : original(...args));
    const [result] = await new ValhallaProvider('http://engine', 'test', request).route({ ...routeInput, roadPreference: 'cycleway' });
    expect(result?.dataConfidence).toBe('low');
    expect(result?.cyclewayRatio).toBeNull();
    expect(result?.roadSafety?.level).toBe('unknown');
  });
  it('retains a working profile when the other has no path and obeys the requested limit', async () => {
    const request = service();
    const original = request.getMockImplementation()!;
    request.mockImplementation(async (...args) => {
      const payload = JSON.parse(String(args[1]?.body));
      return payload.costing_options?.bicycle?.use_roads === 0.8 ? new Response('', { status: 400 }) : original(...args);
    });
    expect(await new ValhallaProvider('http://engine', 'test', request).route({ ...routeInput, alternatives: 1 })).toHaveLength(1);
  });
  it('excludes motorway candidates instead of presenting them as a road preference', async () => {
    const request = service();
    const original = request.getMockImplementation()!;
    request.mockImplementation(async (...args) => String(args[0]).endsWith('/trace_attributes')
      ? Response.json({ edges: [{ length: 1.5, use: 'road', road_class: 'motorway', speed_limit: 100 }] }) : original(...args));
    await expect(new ValhallaProvider('http://engine', 'test', request).route({ ...routeInput, roadPreference: 'road' })).rejects.toThrow('통행 가능한 경로');
  });
  it('does not return successful candidates after an abort during enrichment', async () => {
    const controller = new AbortController();
    const request = service();
    const original = request.getMockImplementation()!;
    request.mockImplementation(async (...args) => { if (String(args[0]).endsWith('/height')) controller.abort(); return original(...args); });
    await expect(new ValhallaProvider('http://engine', 'test', request).route(routeInput, controller.signal)).rejects.toThrow();
  });
});
