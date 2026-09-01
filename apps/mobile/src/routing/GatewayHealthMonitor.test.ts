import { afterEach, describe, expect, it, vi } from 'vitest';
import { GatewayHealthMonitor, type GatewayState } from './GatewayHealthMonitor';

const health = { status: 'ok', graphVersion: 'test', routingProvider: 'valhalla' } as const;

describe('GatewayHealthMonitor', () => {
  afterEach(() => vi.useRealTimers());

  it('lets only the latest health request update state', async () => {
    const pending: Array<{ signal?: AbortSignal; resolve: () => void; reject: () => void }> = [];
    const provider = {
      health: vi.fn((signal?: AbortSignal) => new Promise<typeof health>((resolve, reject) => {
        pending.push({ signal, resolve: () => resolve(health), reject: () => reject(new Error('offline')) });
      })),
    };
    const states: GatewayState[] = [];
    const monitor = new GatewayHealthMonitor();

    const first = monitor.check(provider, (state) => states.push(state));
    const second = monitor.check(provider, (state) => states.push(state));
    expect(pending[0]?.signal?.aborted).toBe(true);
    pending[0]?.reject();
    pending[1]?.resolve();
    await Promise.all([first, second]);

    expect(states).toEqual(['checking', 'checking', 'ready']);
  });

  it('does not update state after cancellation', async () => {
    let rejectRequest: (() => void) | undefined;
    const provider = {
      health: vi.fn(() => new Promise<typeof health>((_resolve, reject) => {
        rejectRequest = () => reject(new Error('cancelled'));
      })),
    };
    const states: GatewayState[] = [];
    const monitor = new GatewayHealthMonitor();

    const request = monitor.check(provider, (state) => states.push(state));
    monitor.cancel();
    rejectRequest?.();
    await request;

    expect(states).toEqual(['checking']);
  });

  it('marks a timed-out health request unavailable', async () => {
    vi.useFakeTimers();
    const provider = {
      health: vi.fn((signal?: AbortSignal) => new Promise<typeof health>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new Error('timeout')));
      })),
    };
    const states: GatewayState[] = [];
    const monitor = new GatewayHealthMonitor(100);

    const request = monitor.check(provider, (state) => states.push(state));
    await vi.advanceTimersByTimeAsync(101);
    await request;

    expect(states).toEqual(['checking', 'unavailable']);
  });
});
