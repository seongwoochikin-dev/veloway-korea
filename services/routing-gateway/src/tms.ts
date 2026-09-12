import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { trafficContextSchema, type Coordinate, type TrafficContext } from '@veloway/domain';

const stationSchema = trafficContextSchema.shape.stations.element.omit({ distanceMeters: true }).extend({
  latitude: z.number().min(33).max(39.5), longitude: z.number().min(124).max(132),
  sourceRow: z.number().int().positive(),
});
const datasetSchema = z.object({
  schemaVersion: z.literal(1), source: z.literal('TMS'),
  year: z.number().int().min(2000).max(2100),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  coordinateMapping: z.literal('XCODE=latitude,YCODE=longitude'),
  metric: z.literal('AADT'), unit: z.literal('vehicles/day'), scope: z.literal('station_total'),
  stations: z.array(stationSchema).min(1).max(100_000),
}).refine((data) => new Set(data.stations.map((s) => s.id)).size === data.stations.length, 'Duplicate station IDs');
export type TmsDataset = z.infer<typeof datasetSchema>;
export const defaultTmsPath = fileURLToPath(new URL('../../../.artifacts/tms/2025/stations.json', import.meta.url));
const indexes = new WeakMap<TmsDataset, Map<string, TmsDataset['stations']>>();
const cell = (value: number) => Math.floor(value / 0.02);
function stationIndex(dataset: TmsDataset) {
  let index = indexes.get(dataset);
  if (!index) {
    index = new Map();
    for (const station of dataset.stations) {
      const key = `${cell(station.latitude)}:${cell(station.longitude)}`;
      const bucket = index.get(key) ?? [];
      bucket.push(station);
      index.set(key, bucket);
    }
    indexes.set(dataset, index);
  }
  return index;
}

export async function loadTmsDataset(path = defaultTmsPath): Promise<TmsDataset | null> {
  try {
    const dataset = datasetSchema.parse(JSON.parse(await readFile(path, 'utf8')));
    stationIndex(dataset);
    return dataset;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    // A configured malformed file must not silently masquerade as valid data.
    throw new Error('TMS 데이터 형식이 올바르지 않습니다. 변환 결과를 확인하세요.', { cause: error });
  }
}

// Local equirectangular projection is sufficient for a 100 m *context* search.
// No result from this search is used to change safety scoring or road access.
function distanceToSegment(point: Coordinate, a: Coordinate, b: Coordinate): number {
  const scale = Math.cos(point.latitude * Math.PI / 180);
  const x1 = (a.longitude - point.longitude) * 111_195 * scale;
  const y1 = (a.latitude - point.latitude) * 111_195;
  const x2 = (b.longitude - point.longitude) * 111_195 * scale;
  const y2 = (b.latitude - point.latitude) * 111_195;
  const dx = x2 - x1, dy = y2 - y1;
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / length2)) : 0;
  return Math.hypot(x1 + t * dx, y1 + t * dy);
}

export function trafficContextForRoute(dataset: TmsDataset | null, coordinates: Coordinate[]): TrafficContext {
  const base = { source: 'TMS' as const, year: dataset?.year ?? null, radiusMeters: 100 as const };
  if (!dataset) return { ...base, status: 'not_loaded', stations: [] };
  const hits = new Map<string, TrafficContext['stations'][number]>();
  const buckets = stationIndex(dataset);
  for (let index = 1; index < coordinates.length; index++) {
    const a = coordinates[index - 1]!, b = coordinates[index]!;
    const minLat = cell(Math.min(a.latitude, b.latitude) - 0.001), maxLat = cell(Math.max(a.latitude, b.latitude) + 0.001);
    const minLon = cell(Math.min(a.longitude, b.longitude) - 0.002), maxLon = cell(Math.max(a.longitude, b.longitude) + 0.002);
    const local: TmsDataset['stations'] = [];
    // Bound work for sparse geometry with unusually long segments.
    if ((maxLat - minLat + 1) * (maxLon - minLon + 1) > 10_000) local.push(...dataset.stations);
    else for (let lat = minLat; lat <= maxLat; lat++) {
      for (let lon = minLon; lon <= maxLon; lon++) local.push(...(buckets.get(`${lat}:${lon}`) ?? []));
    }
    for (const station of local) {
      // Cheap bounding check avoids projection for remote stations/segments.
      if (station.latitude < Math.min(a.latitude, b.latitude) - 0.001
        || station.latitude > Math.max(a.latitude, b.latitude) + 0.001
        || station.longitude < Math.min(a.longitude, b.longitude) - 0.002
        || station.longitude > Math.max(a.longitude, b.longitude) + 0.002) continue;
      const distance = distanceToSegment(station, a, b);
      if (distance <= 100 && Math.round(distance) < (hits.get(station.id)?.distanceMeters ?? Infinity)) {
        const { id, stationId, roadType, routeNumber, section, aadt } = station;
        hits.set(id, { id, stationId, roadType, routeNumber, section, aadt, distanceMeters: Math.round(distance) });
      }
    }
  }
  const sorted = [...hits.values()].sort((a, b) => a.distanceMeters - b.distanceMeters || a.id.localeCompare(b.id));
  return { ...base, status: sorted.length ? 'nearby_only' : 'no_nearby_station', stations: sorted.slice(0, 3) };
}
