import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function documentedRootScripts(markdown) {
  const scripts = new Set();
  // Keep the match on one line so a standalone `pnpm` version check cannot
  // accidentally consume the first word of the following paragraph.
  for (const match of markdown.matchAll(/(?:^|[ \t])pnpm[ \t]+([a-z][a-z0-9:_-]*)\b/gm)) {
    if (!['install', 'exec', 'dlx'].includes(match[1])) scripts.add(match[1]);
  }
  return [...scripts].sort();
}

export function unknownDocumentedScripts(markdown, packageJson) {
  return documentedRootScripts(markdown).filter((script) => !Object.hasOwn(packageJson.scripts ?? {}, script));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const packageJson = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const guide = readFileSync(path.join(ROOT, 'docs', 'learning-guide', '12-app-development-run-guide.md'), 'utf8');
  const unknown = unknownDocumentedScripts(guide, packageJson);
  if (unknown.length > 0) {
    console.error(`✗ 실행 가이드에 존재하지 않는 루트 스크립트가 있습니다: ${unknown.join(', ')}`);
    process.exitCode = 1;
  } else {
    console.log(`✓ 실행 가이드의 pnpm 루트 명령 ${documentedRootScripts(guide).length}개가 package.json과 일치합니다.`);
  }
}
