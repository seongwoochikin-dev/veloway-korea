import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { trafficContextSchema } from '@veloway/domain';
import { loadTmsDataset, trafficContextForRoute, type TmsDataset } from './tms.js';

const station = {
  id: '2025:일반국도:0101-000', stationId: '0101-000', roadType: '일반국도' as const,
  routeNumber: '1', section: 'test section', aadt: 1000,
  latitude: 37.5, longitude: 127.005, sourceRow: 2,
};
export const dataset: TmsDataset = {
  schemaVersion: 1, source: 'TMS', year: 2025, sourceSha256: 'a'.repeat(64),
  coordinateMapping: 'XCODE=latitude,YCODE=longitude', metric: 'AADT', unit: 'vehicles/day', scope: 'station_total',
  stations: [station],
};
const route = [{ latitude: 37.5, longitude: 127 }, { latitude: 37.5, longitude: 127.01 }];

describe('TMS station context', () => {
  it('finds a station in the middle of a segment, without calling it a road match', () => {
    const result = trafficContextForRoute(dataset, route);
    expect(result.status).toBe('nearby_only');
    expect(result.stations[0]).toMatchObject({ aadt: 1000, distanceMeters: 0, stationId: '0101-000' });
    expect(trafficContextSchema.parse(result)).toEqual(result);
  });
  it('does not treat a nearby parallel road as confirmed traffic', () => {
    const result = trafficContextForRoute({ ...dataset, stations: [{ ...station, latitude: 37.5005 }] }, route);
    expect(result.status).toBe('nearby_only');
    expect(result.stations[0]?.distanceMeters).toBeGreaterThan(50);
    expect(result).not.toHaveProperty('trafficVolume');
  });
  it('excludes stations beyond 100 m, including beyond a segment endpoint', () => {
    expect(trafficContextForRoute({ ...dataset, stations: [{ ...station, latitude: 37.502 }] }, route).stations).toEqual([]);
    expect(trafficContextForRoute({ ...dataset, stations: [{ ...station, longitude: 127.012 }] }, route).stations).toEqual([]);
  });
  it('keeps missing feed, no nearby observation, and zero traffic distinct', () => {
    expect(trafficContextForRoute(null, route)).toMatchObject({ status: 'not_loaded', year: null, stations: [] });
    expect(trafficContextForRoute(dataset, [])).toMatchObject({ status: 'no_nearby_station', year: 2025 });
    for (const aadt of [null, 0]) {
      expect(trafficContextForRoute({ ...dataset, stations: [{ ...station, aadt }] }, route).stations[0]?.aadt).toBe(aadt);
    }
  });
  it('handles repeated points and caps the closest stations at three', () => {
    const stations = [4, 3, 2, 1].map((i) => ({ ...station, id: String(i), latitude: 37.5 + i * 0.0001 }));
    expect(trafficContextForRoute({ ...dataset, stations }, [route[0]!, ...route]).stations.map((s) => s.id)).toEqual(['1', '2', '3']);
  });
  it('loads validated files; rejects invalid units, swapped coordinates, highways and duplicate IDs', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ridekr-tms-'));
    const path = join(directory, 'stations.json');
    try {
      expect(await loadTmsDataset(path)).toBeNull();
      await writeFile(path, JSON.stringify(dataset));
      expect(await loadTmsDataset(path)).toEqual(dataset);
      for (const invalid of [
        { ...dataset, unit: 'vehicles/hour' },
        { ...dataset, stations: [{ ...station, latitude: 127, longitude: 37.5 }] },
        { ...dataset, stations: [{ ...station, roadType: '고속국도' }] },
        { ...dataset, stations: [station, station] },
        { ...dataset, stations: [{ ...station, aadt: -1 }] },
      ]) {
        await writeFile(path, JSON.stringify(invalid));
        await expect(loadTmsDataset(path)).rejects.toThrow('TMS 데이터 형식');
      }
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
});
