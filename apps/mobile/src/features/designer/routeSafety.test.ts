import type { RouteCandidate } from '@veloway/domain';
import { describe, expect, it } from 'vitest';
import { canPersistCandidate, isMockCandidate } from './routeSafety';

const candidate = (graphVersion: string) => ({ graphVersion }) as RouteCandidate;

describe('route safety guards', () => {
  it('blocks only server-marked mock candidates', () => {
    expect(isMockCandidate(candidate('mock:local'))).toBe(true);
    expect(isMockCandidate(candidate('2026-08-25-osm'))).toBe(false);
    expect(isMockCandidate(candidate('local-dev'))).toBe(false);
    expect(isMockCandidate(candidate('mock-local'))).toBe(false);
  });

  it('allows a mock candidate only for an explicitly enabled E2E fixture build', () => {
    expect(canPersistCandidate(candidate('mock:e2e-fixture'))).toBe(false);
    expect(canPersistCandidate(candidate('mock:e2e-fixture'), true)).toBe(true);
    expect(canPersistCandidate(candidate('2026-08-25-osm'))).toBe(true);
  });
});
