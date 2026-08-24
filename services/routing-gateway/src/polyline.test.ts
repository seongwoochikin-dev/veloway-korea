import { describe, expect, it } from 'vitest';
import { decodePolyline } from './polyline.js';

describe('Valhalla polyline6 decoder', () => {
  it('decodes signed coordinate deltas', () => {
    const coordinates = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5);
    expect(coordinates).toHaveLength(3);
    expect(coordinates[0]?.latitude).toBeCloseTo(38.5, 5);
    expect(coordinates[0]?.longitude).toBeCloseTo(-120.2, 5);
  });
});
