import { spawnSync } from 'node:child_process';

const version = spawnSync('python3', ['-c', 'import sys; print("%d.%d" % sys.version_info[:2])'], { encoding: 'utf8' });
const [major, minor] = (version.stdout ?? '').trim().split('.').map(Number);
if (version.status !== 0 || !(major > 3 || (major === 3 && minor >= 11))) {
  console.error('TMS 테스트에는 Python 3.11 이상이 필요합니다. python3 설치·버전을 확인하세요.');
  process.exit(1);
}
const result = spawnSync('python3', ['-B', '-m', 'unittest', 'discover', '-s', 'scripts', '-p', 'tms_import_test.py'], { stdio: 'inherit' });
process.exit(result.status ?? 1);
