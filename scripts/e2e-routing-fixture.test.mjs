import { describe, expect, it } from 'vitest';
import {
  createFixtureCandidates,
  FIXTURE_GRAPH_VERSION,
  FIXTURE_HEALTH,
  isFixtureMode,
} from './e2e-routing-fixture.mjs';

describe('deterministic E2E routing fixture', () => {
  it('only accepts known failure modes', () => {
    expect(isFixtureMode('success')).toBe(true);
    expect(isFixtureMode('production')).toBe(false);
  });

  it('returns WGS84 line candidates for the supplied waypoints', () => {
    const candidates = createFixtureCandidates({
      preset: 'safer', alternatives: 3,
      waypoints: [{ latitude: 37.5, longitude: 126.9 }, { latitude: 37.6, longitude: 127.0 }],
    });
    expect(candidates).toHaveLength(3);
    expect(candidates[0]?.geometry.coordinates).toEqual([[126.9, 37.5], [127.0, 37.6]]);
    expect(candidates[0]?.graphVersion).toBe(FIXTURE_GRAPH_VERSION);
  });

  it('identifies itself as a mock provider that the normal app gate rejects', () => {
    expect(FIXTURE_HEALTH).toEqual({
      status: 'ok',
      graphVersion: 'mock:e2e-fixture',
      routingProvider: 'mock',
    });
  });
});
