import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { assessPreflight, MINIMUM_FREE_BYTES } from './valhalla-preflight.mjs';

const readyInput = {
  dockerCliAvailable: true,
  composeAvailable: true,
  daemonAvailable: true,
  freeBytes: MINIMUM_FREE_BYTES,
  pbfFiles: ['south-korea-latest.osm.pbf'],
};

describe('Valhalla preflight', () => {
  it('passes only when the complete local build environment is ready', () => {
    const result = assessPreflight(readyInput);
    expect(result.ok).toBe(true);
    expect(result.checks).toHaveLength(5);
  });

  it('reports a missing Docker installation', () => {
    const result = assessPreflight({
      ...readyInput,
      dockerCliAvailable: false,
      composeAvailable: false,
      daemonAvailable: false,
    });
    expect(result.ok).toBe(false);
    expect(result.checks.filter((check) => !check.ok).map((check) => check.name)).toEqual([
      'Docker CLI',
      'Docker Compose',
      'Docker daemon',
    ]);
  });

  it('rejects insufficient disk space and a missing PBF', () => {
    const result = assessPreflight({
      ...readyInput,
      freeBytes: MINIMUM_FREE_BYTES - 1,
      pbfFiles: [],
    });
    expect(result.ok).toBe(false);
    expect(result.checks.filter((check) => !check.ok).map((check) => check.name)).toEqual([
      '디스크 여유 공간',
      'OSM PBF',
    ]);
  });

  it('keeps rebuild controls local and production pinned to validated tiles', async () => {
    const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const [productionCompose, localCompose] = await Promise.all([
      readFile(path.join(repositoryRoot, 'infra/valhalla/compose.yaml'), 'utf8'),
      readFile(path.join(repositoryRoot, 'infra/valhalla/compose.local.yaml'), 'utf8'),
    ]);

    expect(productionCompose).toMatch(/^\s+use_tiles_ignore_pbf:\s*"True"\s*$/m);
    expect(productionCompose).toMatch(/^\s+force_rebuild:\s*"False"\s*$/m);
    expect(productionCompose).not.toContain('VALHALLA_FORCE_REBUILD');
    expect(localCompose).toContain('VALHALLA_USE_TILES_IGNORE_PBF:-False');
    expect(localCompose).toContain('VALHALLA_FORCE_REBUILD:-False');
    expect(localCompose).toContain('127.0.0.1:8002:8002');
  });
});
