import type { RouteCandidate } from '@veloway/domain';

export function isMockCandidate(candidate: RouteCandidate): boolean {
  return candidate.graphVersion.startsWith('mock:');
}

export function canPersistCandidate(candidate: RouteCandidate, e2eFixtureEnabled = false): boolean {
  return !isMockCandidate(candidate) || e2eFixtureEnabled;
}
