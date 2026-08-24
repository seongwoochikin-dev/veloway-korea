'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/supabase/server';

export async function moderateRoute(reportId: string, action: 'hide' | 'restore') {
  const auth = await requireAdmin();
  if (!auth.configured || !auth.client || !auth.claims || !auth.isAdmin) throw new Error('관리자 권한이 필요합니다.');
  const { error } = await auth.client.rpc('moderate_route', {
    target_report_id: reportId,
    target_action: action,
    action_note: action === 'hide' ? '관리자 화면에서 숨김 처리' : '관리자 화면에서 복구 처리',
  });
  if (error) throw error;
  revalidatePath('/');
}
