import { afterEach, describe, expect, it, vi } from 'vitest';
import { GatewayRoutingProvider } from './GatewayRoutingProvider';

const request = {
  waypoints: [{ latitude: 37.52, longitude: 126.92 }, { latitude: 37.51, longitude: 127.0 }],
  preset: 'balanced' as const,
  alternatives: 3 as const,
};

vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { getSession: vi.fn().mockResolvedValue({ data: { session: null } }) } },
}));
vi.mock('expo-constants', () => ({
  default: { expoConfig: { extra: { e2e: false } } },
}));

describe('GatewayRoutingProvider health', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('accepts a schema-valid health response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      status: 'ok',
      graphVersion: 'local-osm',
      routingProvider: 'valhalla',
    }), { status: 200 })));

    await expect(new GatewayRoutingProvider('http://gateway.test').health()).resolves.toEqual({
      status: 'ok', graphVersion: 'local-osm', routingProvider: 'valhalla',
    });
  });

  it('rejects malformed and non-success responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 503 })));
    await expect(new GatewayRoutingProvider('http://gateway.test').health()).rejects.toThrow(/연결/);
  });

  it('uses a safe message for a non-JSON response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('proxy error', { status: 502 })));
    await expect(new GatewayRoutingProvider('http://gateway.test').health()).rejects.toThrow(/응답/);
  });

  it('cancels a health request when the caller aborts it', async () => {
    vi.stubGlobal('fetch', vi.fn((_input: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })));
    const controller = new AbortController();
    const health = new GatewayRoutingProvider('http://gateway.test').health(controller.signal);
    controller.abort();
    await expect(health).rejects.toThrow(/취소/);
  });

  it('aborts a stalled route request with a user-facing timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_input: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })));
    const route = new GatewayRoutingProvider('http://gateway.test', 100).route(request);
    const rejection = expect(route).rejects.toThrow(/시간이 초과/);
    await vi.advanceTimersByTimeAsync(101);
    await rejection;
  });

  it('keeps the timeout active while reading a stalled response body', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_input: string, init?: RequestInit) => Promise.resolve({
      ok: true,
      json: () => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      }),
    } as Response)));
    const route = new GatewayRoutingProvider('http://gateway.test', 100).route(request);
    const rejection = expect(route).rejects.toThrow(/시간이 초과/);
    await vi.advanceTimersByTimeAsync(101);
    await rejection;
  });

  it('forwards road preference and links caller cancellation to the HTTP request', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn((_input: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      expect(JSON.parse(String(init?.body)).roadPreference).toBe('walk');
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    vi.stubGlobal('fetch', fetchMock);
    const promise = new GatewayRoutingProvider('http://gateway.test').route({ ...request, roadPreference: 'walk' }, controller.signal);
    const rejection = expect(promise).rejects.toThrow(/취소/);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    controller.abort();
    await rejection;
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  });

  it('distinguishes no-route and malformed provider responses', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ candidates: 'broken' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const provider = new GatewayRoutingProvider('http://gateway.test');
    await expect(provider.route(request)).rejects.toThrow(/경로를 찾지 못했습니다/);
    await expect(provider.route(request)).rejects.toThrow(/올바르지 않은 경로 데이터/);
  });
});
