import type { RoadPreference, RoutePreset } from '@veloway/domain';

export interface ValhallaBicycleOptions {
  bicycle_type: 'Hybrid';
  use_roads: number;
  use_hills: number;
  use_ferry: number;
  use_living_streets: number;
  avoid_bad_surfaces: number;
  shortest: boolean;
}

const presets: Record<RoutePreset, ValhallaBicycleOptions> = {
  balanced: {
    bicycle_type: 'Hybrid',
    use_roads: 0.35,
    use_hills: 0.5,
    use_ferry: 0,
    use_living_streets: 0.65,
    avoid_bad_surfaces: 0.65,
    shortest: false,
  },
  safer: {
    bicycle_type: 'Hybrid',
    use_roads: 0.15,
    use_hills: 0.45,
    use_ferry: 0,
    use_living_streets: 0.9,
    avoid_bad_surfaces: 0.8,
    shortest: false,
  },
  low_climb: {
    bicycle_type: 'Hybrid',
    use_roads: 0.3,
    use_hills: 0.05,
    use_ferry: 0,
    use_living_streets: 0.7,
    avoid_bad_surfaces: 0.7,
    shortest: false,
  },
  paved: {
    bicycle_type: 'Hybrid',
    use_roads: 0.4,
    use_hills: 0.5,
    use_ferry: 0,
    use_living_streets: 0.7,
    avoid_bad_surfaces: 1,
    shortest: false,
  },
};

export function presetToValhallaOptions(preset: RoutePreset, preference: RoadPreference = 'recommended') {
  return { ...presets[preset], use_roads: preference === 'road' ? 0.8 : preference === 'cycleway' ? 0 : Math.min(presets[preset].use_roads, 0.15) };
}
