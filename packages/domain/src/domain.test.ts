import { describe, expect, it } from 'vitest';
import { calculateAscent, haversineDistance, removeDuplicateCandidates, serializeGpx } from './index.js';
import type { RouteCandidate } from './index.js';

const candidate = (id: string, offset = 0): RouteCandidate => ({
  id,
  geometry: {
    type: 'LineString',
    coordinates: [
      [126.978 + offset, 37.5665],
      [126.985 + offset, 37.57],
    ],
  },
  distanceMeters: 1000,
  durationSeconds: 180,
  ascentMeters: 10,
  pavedRatio: 0.9,
  cyclewayRatio: 0.7,
  safetyScore: 80,
  dataConfidence: 'high',
  warnings: [],
  graphVersion: 'test',
});

describe('geo utilities', () => {
  it('calculates a realistic Seoul segment distance', () => {
    const distance = haversineDistance(
      { latitude: 37.5665, longitude: 126.978 },
      { latitude: 37.57, longitude: 126.985 },
    );
    expect(distance).toBeGreaterThan(700);
    expect(distance).toBeLessThan(800);
  });

  it('ignores one-meter elevation noise and sums meaningful climbing', () => {
    expect(calculateAscent([10, 10.5, 14, 13, 20])).toBe(11);
  });

  it('removes highly overlapping alternatives', () => {
    expect(removeDuplicateCandidates([candidate('a'), candidate('b'), candidate('c', 0.1)])).toHaveLength(2);
  });
});

describe('GPX 1.1', () => {
  it('escapes names and keeps longitude/latitude in the correct attributes', () => {
    const gpx = serializeGpx('한강 & 남산', candidate('a'), [12, 15]);
    expect(gpx).toContain('version="1.1"');
    expect(gpx).toContain('한강 &amp; 남산');
    expect(gpx).toContain('<trkpt lat="37.5665" lon="126.978"><ele>12</ele></trkpt>');
  });
});
