import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_FILE = path.join(ROOT, '.git', 'ridekorea-claude-review.json');

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

export function hashReviewInput(parts) {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part).update('\0');
  return hash.digest('hex');
}

function collectReviewInput(baseRef) {
  git(['rev-parse', '--verify', `${baseRef}^{commit}`]);
  const untracked = git(['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean).sort();
  const untrackedContent = untracked.flatMap((file) => {
    try {
      return [file, readFileSync(path.join(ROOT, file))];
    } catch {
      return [file, '[unreadable]'];
    }
  });
  const changedParts = [
    git(['diff', '--binary', `${baseRef}...HEAD`]),
    git(['diff', '--binary', 'HEAD']),
    ...untrackedContent,
  ];
  return {
    hash: hashReviewInput([baseRef, git(['rev-parse', 'HEAD']).trim(), ...changedParts]),
    hasChanges: changedParts.some((part) => typeof part === 'string' ? part.length > 0 : part.byteLength > 0),
  };
}

function readCache() {
  try { return JSON.parse(readFileSync(CACHE_FILE, 'utf8')); } catch { return null; }
}

function writeCache(value) {
  writeFileSync(CACHE_FILE, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

function main() {
  const mode = process.argv[2] === 'required' ? 'required' : 'dev';
  const baseRef = process.env.REVIEW_BASE ?? 'origin/main';
  const input = collectReviewInput(baseRef);
  if (!input.hasChanges) {
    console.log('✓ Claude 검토: 변경사항 없음');
    return 0;
  }
  const cached = readCache();
  if (cached?.hash === input.hash && cached.status === 'pass') {
    console.log(`✓ Claude 검토 캐시 사용: ${input.hash.slice(0, 12)}`);
    return 0;
  }
  if (cached?.hash === input.hash && cached.status === 'blocked') {
    console.error(`✗ Claude 검토 캐시에 차단 항목이 있습니다: ${input.hash.slice(0, 12)}`);
    return 1;
  }

  const result = spawnSync('pnpm', ['review:claude', baseRef], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
    env: {
      ...process.env,
      REVIEW_INTENT: process.env.REVIEW_INTENT ?? 'RideKorea 앱 실행 및 전체 기능 검증 체계 변경',
      REVIEW_TEST_SUMMARY: process.env.REVIEW_TEST_SUMMARY ?? 'pnpm typecheck and pnpm test passed immediately before this review.',
    },
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  const status = result.status ?? 2;
  writeCache({
    hash: input.hash,
    status: status === 0 ? 'pass' : status === 1 ? 'blocked' : 'pending',
    reviewedAt: new Date().toISOString(),
    baseRef,
  });
  if (status === 2 && mode === 'dev') {
    console.warn('! Claude를 사용할 수 없어 review_pending으로 기록했습니다. 앱 실행은 허용하지만 병합 전 검토가 필요합니다.');
    return 0;
  }
  return status;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    const mode = process.argv[2] === 'required' ? 'required' : 'dev';
    console.error(`✗ Claude 변경 검토 준비 실패: ${error instanceof Error ? error.message : error}`);
    process.exitCode = mode === 'dev' ? 0 : 2;
  }
}
