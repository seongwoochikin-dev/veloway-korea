import { redirect } from 'next/navigation';
import { isConfigured, requireAdmin } from '@/lib/supabase/server';
import { signInWithGoogle } from './actions';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (isConfigured()) {
    const auth = await requireAdmin();
    if (auth.claims && auth.isAdmin) redirect('/');
  }

  return (
    <main className="shell login">
      <section className="login-card">
        <div className="eyebrow">VELO WAY OPS</div>
        <h1>운영 센터</h1>
        <p>신고 내용에는 민감한 사용자 정보가 포함될 수 있습니다. 관리자 권한이 부여된 계정만 접근할 수 있습니다.</p>
        {isConfigured() ? (
          <form action={signInWithGoogle}><button className="button primary" type="submit">Google로 관리자 로그인</button></form>
        ) : (
          <p><code>NEXT_PUBLIC_SUPABASE_URL</code>과 publishable 키를 설정하세요.</p>
        )}
      </section>
    </main>
  );
}
