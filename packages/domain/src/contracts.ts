import { z } from 'zod';

export const coordinateSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export type Coordinate = z.infer<typeof coordinateSchema>;

export const routePresetSchema = z.enum(['balanced', 'safer', 'low_climb', 'paved']);
export type RoutePreset = z.infer<typeof routePresetSchema>;

export const routeRequestSchema = z.object({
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

export interface RouteCandidate {
  id: string;
  geometry: LineString;
  distanceMeters: number;
  durationSeconds: number;
  ascentMeters: number;
  pavedRatio: number | null;
  cyclewayRatio: number | null;
  safetyScore: number;
  dataConfidence: DataConfidence;
  warnings: string[];
  graphVersion: string;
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
  dataConfidence: z.enum(['high', 'medium', 'low']),
  warnings: z.array(z.string()),
  graphVersion: z.string(),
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
