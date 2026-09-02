import { describe, expect, it } from 'vitest';
import { LatestRequestGuard } from './latestRequestGuard';

describe('community route request ordering', () => {
  it('accepts only the newest overlapping request', () => {
    const guard = new LatestRequestGuard();
    const slowRequest = guard.begin();
    const newestRequest = guard.begin();

    expect(guard.isLatest(slowRequest)).toBe(false);
    expect(guard.isLatest(newestRequest)).toBe(true);
  });

  it('rejects a response after the route list unmounts', () => {
    const guard = new LatestRequestGuard();
    const pendingRequest = guard.begin();

    guard.invalidate();

    expect(guard.isLatest(pendingRequest)).toBe(false);
  });
});
