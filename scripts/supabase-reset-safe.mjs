import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeSupabaseOutput } from './supabase-safe.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RESET_ARGS = ['exec', 'supabase', 'db', 'reset', '--local', '--network-id', 'ridekorea-local'];

export function runSupabaseReset() {
  return spawnSync('pnpm', RESET_ARGS, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
}

export async function resetLocalSupabase({
  execute = runSupabaseReset,
  pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  logger = console,
  attempts = 2,
} = {}) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const result = execute();
    if (!result.error && result.status === 0) {
      logger.log(`✓ 로컬 Supabase DB 초기화 완료 (${attempt}/${attempts})`);
      return;
    }

    if (attempt < attempts) {
      logger.warn(`! Supabase DB 초기화가 중단되어 3초 후 한 번 더 시도합니다 (${attempt}/${attempts})`);
      await pause(3_000);
      continue;
    }

    const safeOutput = sanitizeSupabaseOutput([result.stdout, result.stderr].filter(Boolean).join('\n')).trim();
    if (safeOutput) logger.error(safeOutput);
    throw new Error(`로컬 Supabase DB 초기화 실패 (${attempts}회 시도)`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await resetLocalSupabase();
  } catch (error) {
    console.error(`✗ ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
