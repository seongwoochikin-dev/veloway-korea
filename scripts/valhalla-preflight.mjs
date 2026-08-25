import { spawnSync } from 'node:child_process';
import { readdir, statfs } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const MINIMUM_FREE_BYTES = 15 * 1024 ** 3;

export function formatGiB(bytes) {
  return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}

export function assessPreflight({
  dockerCliAvailable,
  composeAvailable,
  daemonAvailable,
  freeBytes,
  pbfFiles,
}) {
  const checks = [
    {
      name: 'Docker CLI',
      ok: dockerCliAvailable,
      detail: dockerCliAvailable ? '설치됨' : '설치되지 않음',
    },
    {
      name: 'Docker Compose',
      ok: composeAvailable,
      detail: composeAvailable ? '사용 가능' : 'docker compose 플러그인을 사용할 수 없음',
    },
    {
      name: 'Docker daemon',
      ok: daemonAvailable,
      detail: daemonAvailable ? '실행 중' : '실행 중이 아니거나 현재 사용자에게 권한이 없음',
    },
    {
      name: '디스크 여유 공간',
      ok: freeBytes >= MINIMUM_FREE_BYTES,
      detail: `${formatGiB(freeBytes)} 사용 가능 (최소 ${formatGiB(MINIMUM_FREE_BYTES)} 필요)`,
    },
    {
      name: 'OSM PBF',
      ok: pbfFiles.length > 0,
      detail: pbfFiles.length > 0 ? pbfFiles.join(', ') : '없음 — pnpm valhalla:download 실행 필요',
    },
  ];

  return {
    ok: checks.every((check) => check.ok),
    checks,
  };
}

function commandSucceeds(command, args) {
  const result = spawnSync(command, args, { stdio: 'ignore', timeout: 10_000 });
  return !result.error && result.status === 0;
}

async function pbfFilesIn(dataDirectory) {
  try {
    return (await readdir(dataDirectory))
      .filter((entry) => entry.endsWith('.osm.pbf'))
      .sort();
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
}

export async function collectPreflight({ dataDirectory } = {}) {
  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const resolvedDataDirectory = dataDirectory ?? path.join(repositoryRoot, 'infra', 'valhalla', 'data');
  let fileSystem;
  try {
    fileSystem = await statfs(resolvedDataDirectory);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
    fileSystem = await statfs(path.dirname(resolvedDataDirectory));
  }
  const dockerCliAvailable = commandSucceeds('docker', ['--version']);
  const composeAvailable = dockerCliAvailable && commandSucceeds('docker', ['compose', 'version']);
  const daemonAvailable = dockerCliAvailable && commandSucceeds('docker', ['info']);

  return assessPreflight({
    dockerCliAvailable,
    composeAvailable,
    daemonAvailable,
    freeBytes: fileSystem.bavail * fileSystem.bsize,
    pbfFiles: await pbfFilesIn(resolvedDataDirectory),
  });
}

async function main() {
  const result = await collectPreflight();
  console.log('Valhalla 로컬 실행 사전 점검');
  for (const check of result.checks) {
    console.log(`${check.ok ? '✓' : '✗'} ${check.name}: ${check.detail}`);
  }

  if (!result.ok) {
    console.error('\n실패한 항목을 해결한 뒤 다시 pnpm valhalla:check를 실행하세요.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
