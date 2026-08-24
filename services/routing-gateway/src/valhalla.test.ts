import { describe, expect, it } from 'vitest';
import { analyzeEdges } from './valhalla.js';

describe('Valhalla edge scoring', () => {
  it('weights surface and cycleway ratios by edge length', () => {
    const result = analyzeEdges([
      { length: 8, surface: 'paved_smooth', use: 'cycleway', bicycle_network: 1, road_class: 'residential' },
      { length: 2, surface: 'gravel', unpaved: true, road_class: 'primary' },
    ], 'safer');
    expect(result.pavedRatio).toBeCloseTo(0.8);
    expect(result.cyclewayRatio).toBeCloseTo(0.8);
    expect(result.safetyScore).toBeGreaterThan(80);
    expect(result.confidence).toBe('high');
  });

  it('marks missing attributes as low confidence instead of assuming safety', () => {
    const result = analyzeEdges([{ length: 3 }, { length: 2, use: 'steps' }], 'balanced');
    expect(result.pavedRatio).toBeNull();
    expect(result.confidence).toBe('low');
    expect(result.warnings.join(' ')).toContain('계단');
  });
});
