import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function sanitizeSupabaseOutput(output) {
  return String(output)
    .replace(/("?(?:SECRET_KEY|SERVICE_ROLE_KEY|JWT_SECRET|ANON_KEY|S3_PROTOCOL_ACCESS_KEY_SECRET)"?\s*[:=]\s*)"?[^"\s,}]+"?/gi, '$1[REDACTED]')
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, '[REDACTED_SUPABASE_SECRET]')
    .replace(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/g, '[REDACTED_JWT]');
}

export function startLocalSupabase(extraArgs = process.argv.slice(2)) {
  const result = spawnSync(
    'pnpm',
    ['exec', 'supabase', 'start', '--network-id', 'ridekorea-local', '--yes', ...extraArgs],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
  );
  if (result.error || result.status !== 0) {
    const safeOutput = sanitizeSupabaseOutput([result.stdout, result.stderr].filter(Boolean).join('\n')).trim();
    if (safeOutput) console.error(safeOutput);
    throw new Error('로컬 Supabase 시작 실패');
  }
  console.log('✓ 로컬 Supabase 시작 완료 (키와 토큰은 출력하지 않음)');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    startLocalSupabase();
  } catch (error) {
    console.error(`✗ ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
