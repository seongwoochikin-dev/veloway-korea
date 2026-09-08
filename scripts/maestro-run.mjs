import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appId = process.env.APP_ID ?? 'kr.co.ridekr.app';
const flows = process.argv.slice(2);
const selected = flows.length > 0 ? flows : ['.maestro/smoke.yml', '.maestro/route-design.yml', '.maestro/gpx-share.yml'];
const artifactRoot = path.resolve(ROOT, process.env.MAESTRO_ARTIFACT_DIR ?? '.artifacts/maestro');

function requireCommand(command, args, timeout = 10_000) {
  const result = spawnSync(command, args, { stdio: 'ignore', timeout });
  if (result.error || result.status !== 0) throw new Error(`${command} 명령을 사용할 수 없습니다.`);
}

try {
  requireCommand('adb', ['get-state']);
  // Maestro's first JVM startup can exceed ten seconds on a cold CI runner.
  requireCommand('maestro', ['--version'], 60_000);
  mkdirSync(artifactRoot, { recursive: true });
  for (const flow of selected) {
    const name = path.basename(flow, path.extname(flow)).replace(/[^a-z0-9_-]/gi, '-');
    const flowArtifacts = path.join(artifactRoot, name);
    mkdirSync(flowArtifacts, { recursive: true });
    console.log(`Maestro 실행: ${flow} (${appId})`);
    const result = spawnSync('maestro', [
      'test', '--no-ansi', '--format', 'JUNIT', '--output', path.join(flowArtifacts, 'junit.xml'),
      '--test-output-dir', path.join(flowArtifacts, 'run'), '-e', `APP_ID=${appId}`, flow,
    ], {
      cwd: ROOT,
      stdio: 'inherit',
      timeout: 10 * 60_000,
      env: {
        ...process.env,
        MAESTRO_CLI_NO_ANALYTICS: '1',
        MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true',
      },
    });
    if (result.error || result.status !== 0) process.exit(result.status ?? 1);
  }
} catch (error) {
  console.error(`✗ ${error instanceof Error ? error.message : error}`);
  console.error('Maestro 설치: https://docs.maestro.dev/getting-started/installing-maestro');
  process.exitCode = 1;
}
