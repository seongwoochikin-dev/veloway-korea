import type { RouteCandidate } from '@veloway/domain';

export function isMockCandidate(candidate: RouteCandidate): boolean {
  return candidate.graphVersion.startsWith('mock:');
}
