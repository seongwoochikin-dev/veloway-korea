import { routeResponseSchema, type RouteRequest, type RoutingProvider } from '@veloway/domain';
import Constants from 'expo-constants';
import { supabase } from '@/lib/supabase';
import { resolveRoutingTimeout } from '../config/e2eBuild';

export type GatewayHealth = {
  status: 'ok';
  graphVersion: string;
  routingProvider: 'valhalla' | 'mock';
};

const DEFAULT_TIMEOUT_MS = resolveRoutingTimeout(
  process.env.EXPO_PUBLIC_E2E_MODE,
  Constants.expoConfig?.extra?.e2e,
  process.env.EXPO_PUBLIC_ROUTING_TIMEOUT_MS,
);

function isGatewayHealth(value: unknown): value is GatewayHealth {
  return typeof value === 'object' && value !== null &&
    'status' in value && value.status === 'ok' &&
    'graphVersion' in value && typeof value.graphVersion === 'string' && value.graphVersion.length > 0 &&
    'routingProvider' in value && (value.routingProvider === 'valhalla' || value.routingProvider === 'mock');
}

async function fetchJsonWithTimeout(
  input: string,
  init: RequestInit,
  upstreamSignal: AbortSignal | undefined,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<{ response: Response; body: unknown }> {
  const controller = new AbortController();
  let timedOut = false;
  const abortFromUpstream = () => controller.abort();
  if (upstreamSignal?.aborted) controller.abort();
  else upstreamSignal?.addEventListener('abort', abortFromUpstream, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetch(input, { ...init, signal: controller.signal });
    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      if (timedOut) throw new Error(timeoutMessage);
      if (upstreamSignal?.aborted) throw new Error('경로 요청이 취소되었습니다.');
      throw new Error('라우팅 서버 응답을 확인할 수 없습니다.', { cause: error });
    }
    return { response, body };
  } catch (error) {
    if (timedOut) throw new Error(timeoutMessage);
    if (upstreamSignal?.aborted) throw new Error('경로 요청이 취소되었습니다.');
    throw error;
  } finally {
    clearTimeout(timeout);
    upstreamSignal?.removeEventListener('abort', abortFromUpstream);
  }
}

export class GatewayRoutingProvider implements RoutingProvider {
  constructor(
    private readonly baseUrl = process.env.EXPO_PUBLIC_ROUTING_API_URL ?? 'http://localhost:4100',
    private readonly timeoutMs = DEFAULT_TIMEOUT_MS,
  ) {}

  async health(signal?: AbortSignal): Promise<GatewayHealth> {
    const { response, body } = await fetchJsonWithTimeout(
      `${this.baseUrl}/health`, {}, signal, Math.min(this.timeoutMs, 5_000), '라우팅 서버 응답 시간이 초과되었습니다.',
    );
    if (!response.ok || !isGatewayHealth(body)) throw new Error('라우팅 서버에 연결할 수 없습니다.');
    return body;
  }

  async route(request: RouteRequest, signal?: AbortSignal) {
    const { data } = await supabase.auth.getSession();
    const { response, body } = await fetchJsonWithTimeout(`${this.baseUrl}/v1/routes`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(data.session?.access_token ? { authorization: `Bearer ${data.session.access_token}` } : {}),
      },
      body: JSON.stringify(request),
    }, signal, this.timeoutMs, '경로 요청 시간이 초과되었습니다.');
    if (!response.ok) {
      const message = typeof body === 'object' && body && 'message' in body ? String(body.message) : '경로 요청에 실패했습니다.';
      throw new Error(message);
    }
    if (typeof body === 'object' && body && 'candidates' in body && Array.isArray(body.candidates) && body.candidates.length === 0) {
      throw new Error('사용 가능한 경로를 찾지 못했습니다. 경유점을 조정해 주세요.');
    }
    const parsed = routeResponseSchema.safeParse(body);
    if (!parsed.success) throw new Error('라우팅 서버가 올바르지 않은 경로 데이터를 반환했습니다.');
    return parsed.data.candidates;
  }
}
