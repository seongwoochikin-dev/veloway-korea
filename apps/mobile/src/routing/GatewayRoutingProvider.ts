import { routeResponseSchema, type RouteRequest, type RoutingProvider } from '@veloway/domain';
import { supabase } from '@/lib/supabase';

export class GatewayRoutingProvider implements RoutingProvider {
  constructor(private readonly baseUrl = process.env.EXPO_PUBLIC_ROUTING_API_URL ?? 'http://localhost:4100') {}

  async route(request: RouteRequest, signal?: AbortSignal) {
    const { data } = await supabase.auth.getSession();
    const response = await fetch(`${this.baseUrl}/v1/routes`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(data.session?.access_token ? { authorization: `Bearer ${data.session.access_token}` } : {}),
      },
      body: JSON.stringify(request),
      signal,
    });
    const body: unknown = await response.json();
    if (!response.ok) {
      const message = typeof body === 'object' && body && 'message' in body ? String(body.message) : '경로 요청에 실패했습니다.';
      throw new Error(message);
    }
    return routeResponseSchema.parse(body).candidates;
  }
}
