import { z } from 'zod';

export const coordinateSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export type Coordinate = z.infer<typeof coordinateSchema>;

export const routePresetSchema = z.enum(['balanced', 'safer', 'low_climb', 'paved']);
export type RoutePreset = z.infer<typeof routePresetSchema>;

export const roadPreferenceSchema = z.enum(['recommended', 'cycleway', 'road', 'walk']);
export type RoadPreference = z.infer<typeof roadPreferenceSchema>;

export const routeRequestSchema = z.object({
  roadPreference: roadPreferenceSchema.optional(),
  waypoints: z.array(coordinateSchema).min(2).max(12),
  preset: routePresetSchema.default('balanced'),
  alternatives: z.number().int().min(1).max(3).default(3),
});

export type RouteRequest = z.infer<typeof routeRequestSchema>;

export type DataConfidence = 'high' | 'medium' | 'low';

export interface LineString {
  type: 'LineString';
  coordinates: [longitude: number, latitude: number][];
}

export const roadSafetySchema = z.object({
  level: z.enum(['lower_risk', 'caution', 'high_risk', 'unknown', 'walk']),
  roadRatio: z.number().min(0).max(1).nullable(),
  sharedPathRatio: z.number().min(0).max(1).nullable(),
  maxSpeedLimitKph: z.number().nonnegative().nullable(),
  speedLimitCoverage: z.number().min(0).max(1),
  // No traffic feed is connected. Null must never be interpreted as zero traffic.
  trafficVolume: z.null(),
  observedVehicleSpeedKph: z.null(),
  reasons: z.array(z.string()),
});
export type RoadSafety = z.infer<typeof roadSafetySchema>;

// Proximity is supporting context, never proof that a route uses this road.
export const trafficContextSchema = z.object({
  status: z.enum(['not_loaded', 'no_nearby_station', 'nearby_only']),
  source: z.literal('TMS'),
  year: z.number().int().min(2000).max(2100).nullable(),
  radiusMeters: z.literal(100),
  stations: z.array(z.object({
    id: z.string(), stationId: z.string(),
    roadType: z.enum(['일반국도', '지방도', '국가지원지방도']),
    routeNumber: z.string(), section: z.string(),
    aadt: z.number().int().nonnegative().nullable(),
    distanceMeters: z.number().nonnegative().max(100),
  })).max(3),
});
export type TrafficContext = z.infer<typeof trafficContextSchema>;

export interface RouteCandidate {
  id: string;
  geometry: LineString;
  distanceMeters: number;
  durationSeconds: number;
  ascentMeters: number;
  pavedRatio: number | null;
  cyclewayRatio: number | null;
  safetyScore: number;
  safetyModelVersion?: string;
  dataConfidence: DataConfidence;
  warnings: string[];
  graphVersion: string;
  travelMode?: 'bicycle' | 'walk';
  roadSafety?: RoadSafety;
  trafficContext?: TrafficContext;
  recommendationReason?: string;
  segments?: Array<{ fromWaypointIndex: number; preference: RoadPreference; candidateId: string; travelMode: 'bicycle' | 'walk'; graphVersion?: string }>;

}

export interface CameraOptions {
  center: Coordinate;
  zoom?: number;
  animated?: boolean;
}

export interface MapMarker {
  id: string;
  coordinate: Coordinate;
  label?: string;
  draggable?: boolean;
}

export interface MapPolyline {
  id: string;
  coordinates: Coordinate[];
  color: string;
  width: number;
}

export interface MapAdapter {
  moveCamera(options: CameraOptions): void;
  setMarkers(markers: MapMarker[]): void;
  setPolylines(polylines: MapPolyline[]): void;
  getCurrentLocation(): Promise<Coordinate>;
  subscribeToMapPress(listener: (coordinate: Coordinate) => void): () => void;
}

export interface RoutingProvider {
  route(request: RouteRequest, signal?: AbortSignal): Promise<RouteCandidate[]>;
}

export const routeCandidateSchema: z.ZodType<RouteCandidate> = z.object({
  id: z.string().min(1),
  geometry: z.object({
    type: z.literal('LineString'),
    coordinates: z.array(z.tuple([z.number(), z.number()])).min(2),
  }),
  distanceMeters: z.number().nonnegative(),
  durationSeconds: z.number().nonnegative(),
  ascentMeters: z.number().nonnegative(),
  pavedRatio: z.number().min(0).max(1).nullable(),
  cyclewayRatio: z.number().min(0).max(1).nullable(),
  safetyScore: z.number().min(0).max(100),
  safetyModelVersion: z.string().optional(),
  dataConfidence: z.enum(['high', 'medium', 'low']),
  warnings: z.array(z.string()),
  graphVersion: z.string(),
  travelMode: z.enum(['bicycle', 'walk']).optional(),
  roadSafety: roadSafetySchema.optional(),
  trafficContext: trafficContextSchema.optional(),
  recommendationReason: z.string().optional(),
  segments: z.array(z.object({
    fromWaypointIndex: z.number().int().nonnegative(),
    preference: roadPreferenceSchema,
    candidateId: z.string(),
    graphVersion: z.string().optional(),
    travelMode: z.enum(['bicycle', 'walk']),
  })).optional(),
});

export const routeResponseSchema = z.object({
  candidates: z.array(routeCandidateSchema).max(3),
});

export const placeSearchResultSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string(),
  coordinate: coordinateSchema,
});
export type PlaceSearchResult = z.infer<typeof placeSearchResultSchema>;
export const placeSearchResponseSchema = z.object({ results: z.array(placeSearchResultSchema).max(10) });
