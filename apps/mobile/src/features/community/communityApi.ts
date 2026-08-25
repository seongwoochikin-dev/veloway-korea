import { supabase } from '@/lib/supabase';
import type { CommunityRoute } from './types';

export async function listCommunityRoutes(sort: 'latest' | 'popular' = 'latest') {
  const query = supabase
    .from('community_routes')
    .select('*')
    .limit(30)
    .order(sort === 'popular' ? 'like_count' : 'created_at', { ascending: false });
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as CommunityRoute[];
}

export async function listSavedRoutes() {
  const { data, error } = await supabase.from('saved_routes').select('*').order('saved_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as CommunityRoute[];
}

export async function listMyRoutes() {
  const { data, error } = await supabase.from('my_routes').select('*').order('updated_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as CommunityRoute[];
}

export async function toggleBookmark(routeId: string) {
  const { error } = await supabase.rpc('toggle_bookmark', { target_route_id: routeId });
  if (error) throw error;
}

export async function toggleLike(routeId: string) {
  const { error } = await supabase.rpc('toggle_like', { target_route_id: routeId });
  if (error) throw error;
}

export async function reportRoute(routeId: string, reason: string) {
  const { error } = await supabase.rpc('report_route', { target_route_id: routeId, report_reason: reason });
  if (error) throw error;
}

export async function cloneRoute(routeId: string) {
  const { data, error } = await supabase.rpc('clone_route', { source_id: routeId });
  if (error) throw error;
  return data as string;
}
