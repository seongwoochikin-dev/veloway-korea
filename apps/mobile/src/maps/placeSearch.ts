import { placeSearchResponseSchema, type PlaceSearchResult } from '@veloway/domain';
import { supabase } from '@/lib/supabase';

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<PlaceSearchResult[]> {
  const baseUrl = process.env.EXPO_PUBLIC_ROUTING_API_URL ?? 'http://localhost:4100';
  const { data } = await supabase.auth.getSession();
  const response = await fetch(`${baseUrl}/v1/search?q=${encodeURIComponent(query)}`, {
    headers: data.session?.access_token ? { authorization: `Bearer ${data.session.access_token}` } : {},
    signal,
  });
  const body: unknown = await response.json();
  if (!response.ok) {
    const message = typeof body === 'object' && body && 'message' in body ? String(body.message) : '검색에 실패했습니다.';
    throw new Error(message);
  }
  return placeSearchResponseSchema.parse(body).results;
}
