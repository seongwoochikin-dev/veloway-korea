import { describe, expect, it } from 'vitest';
import { documentedRootScripts, unknownDocumentedScripts } from './docs-command-check.mjs';

describe('development guide commands', () => {
  it('extracts root scripts but ignores install and filtered commands', () => {
    const markdown = 'pnpm app:dev\npnpm install\npnpm --filter @veloway/mobile dev\npnpm verify:full\n';
    expect(documentedRootScripts(markdown)).toEqual(['app:dev', 'verify:full']);
  });

  it('reports commands missing from package.json', () => {
    expect(unknownDocumentedScripts('pnpm app:dev\npnpm missing', { scripts: { 'app:dev': 'node app' } }))
      .toEqual(['missing']);
  });
});
