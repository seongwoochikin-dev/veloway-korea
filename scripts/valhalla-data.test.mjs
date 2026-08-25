import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PBF_NAME,
  downloadValhallaData,
  parseMd5,
  validatePbfFileName,
} from './valhalla-data.mjs';

describe('Valhalla OSM data download', () => {
  it('parses the checksum format published by Geofabrik', () => {
    expect(parseMd5('0123456789abcdef0123456789ABCDEF  south-korea-latest.osm.pbf\n'))
      .toBe('0123456789abcdef0123456789abcdef');
    expect(() => parseMd5('not-a-checksum')).toThrow(/MD5/);
  });

  it('accepts only a plain OSM PBF filename', () => {
    expect(validatePbfFileName('capital-region.osm.pbf')).toBe('capital-region.osm.pbf');
    expect(() => validatePbfFileName('../outside.osm.pbf')).toThrow(/fileName/);
    expect(() => validatePbfFileName('map.pbf')).toThrow(/fileName/);
  });

  it('downloads, verifies, and records source metadata', async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), 'ridekorea-valhalla-'));
    const body = new TextEncoder().encode('small test pbf payload');
    const md5 = createHash('md5').update(body).digest('hex');
    const fetchImpl = async (url) => url.endsWith('.md5')
      ? new Response(`${md5}  fixture.osm.pbf\n`)
      : new Response(body);

    const result = await downloadValhallaData({
      dataDirectory,
      pbfUrl: 'https://example.test/fixture.osm.pbf',
      fetchImpl,
      minimumFreeBytes: 0,
    });

    expect(result.downloaded).toBe(true);
    expect(new Uint8Array(await readFile(path.join(dataDirectory, DEFAULT_PBF_NAME)))).toEqual(body);
    const metadata = JSON.parse(await readFile(
      path.join(dataDirectory, `${DEFAULT_PBF_NAME}.metadata.json`),
      'utf8',
    ));
    expect(metadata).toMatchObject({
      source: 'https://example.test/fixture.osm.pbf',
      md5,
    });
  });

  it('keeps a previous good file and removes its unique partial file after MD5 mismatch', async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), 'ridekorea-valhalla-'));
    const targetPath = path.join(dataDirectory, DEFAULT_PBF_NAME);
    await writeFile(targetPath, 'previous good data');
    const fetchImpl = async (url) => url.endsWith('.md5')
      ? new Response('0123456789abcdef0123456789abcdef  fixture.osm.pbf\n')
      : new Response('corrupted replacement');

    await expect(downloadValhallaData({ dataDirectory, fetchImpl, minimumFreeBytes: 0 }))
      .rejects.toThrow(/MD5 불일치/);
    expect(await readFile(targetPath, 'utf8')).toBe('previous good data');
    expect((await readdir(dataDirectory)).filter((name) => name.includes('.part-'))).toEqual([]);
  });

  it('skips the PBF response when the existing checksum already matches', async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), 'ridekorea-valhalla-'));
    const body = 'already current';
    const md5 = createHash('md5').update(body).digest('hex');
    await writeFile(path.join(dataDirectory, DEFAULT_PBF_NAME), body);
    const fetchImpl = vi.fn().mockResolvedValue(new Response(`${md5}  fixture.osm.pbf\n`));

    const result = await downloadValhallaData({ dataDirectory, fetchImpl, minimumFreeBytes: 0 });
    expect(result.downloaded).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('rejects insufficient disk space before making a network request', async () => {
    const dataDirectory = await mkdtemp(path.join(tmpdir(), 'ridekorea-valhalla-'));
    const fetchImpl = vi.fn();
    await expect(downloadValhallaData({
      dataDirectory,
      fetchImpl,
      minimumFreeBytes: Number.MAX_SAFE_INTEGER,
    })).rejects.toThrow(/디스크 여유 공간/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
