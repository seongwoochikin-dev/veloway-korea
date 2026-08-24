import { redirect } from 'next/navigation';
import { moderateRoute } from './actions';
import { requireAdmin } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

type AdminReport = {
  id: string;
  reason: string;
  status: string;
  created_at: string;
  route_name: string;
  reporter_name: string | null;
  owner_name: string | null;
  hidden_at: string | null;
};

export default async function DashboardPage() {
  const auth = await requireAdmin();
  if (!auth.configured || !auth.claims || !auth.isAdmin || !auth.client) redirect('/login');
  const { data, error } = await auth.client
    .from('admin_reports')
    .select('*')
    .eq('status', 'open')
    .order('created_at', { ascending: true });
  if (error) throw error;
  const reports = (data ?? []) as AdminReport[];

  return (
    <main className="shell">
      <header className="topbar">
        <div><div className="eyebrow">VELO WAY OPS</div><h1>신고 검토</h1></div>
        <div className="status">미처리 {reports.length}건</div>
      </header>
      <section className="grid">
        {reports.length === 0 && <div className="empty">처리할 신고가 없습니다.</div>}
        {reports.map((report) => (
          <article className="report" key={report.id}>
            <div>
              <div className="eyebrow">{report.hidden_at ? '현재 숨김' : '현재 공개'}</div>
              <h2>{report.route_name}</h2>
              <div className="meta">작성자 {report.owner_name ?? '알 수 없음'} · 신고자 {report.reporter_name ?? '알 수 없음'} · {new Date(report.created_at).toLocaleString('ko-KR')}</div>
              <p className="reason">{report.reason}</p>
            </div>
            <div className="actions">
              <form action={moderateRoute.bind(null, report.id, 'hide')}><button aria-label={`${report.route_name} 숨김`} className="button primary" type="submit">숨김</button></form>
              <form action={moderateRoute.bind(null, report.id, 'restore')}><button aria-label={`${report.route_name} 복구`} className="button secondary" type="submit">복구</button></form>
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}
