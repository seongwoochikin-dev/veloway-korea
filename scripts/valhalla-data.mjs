import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, statfs, writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { MINIMUM_FREE_BYTES, formatGiB } from './valhalla-preflight.mjs';

export const DEFAULT_PBF_URL = 'https://download.geofabrik.de/asia/south-korea-latest.osm.pbf';
export const DEFAULT_PBF_NAME = 'south-korea-latest.osm.pbf';

export function validatePbfFileName(fileName) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.osm\.pbf$/.test(fileName)) {
    throw new Error('fileName은 디렉터리를 포함하지 않는 .osm.pbf 파일명이어야 합니다.');
  }
  return fileName;
}

export function parseMd5(text) {
  const checksum = text.trim().match(/^([a-fA-F0-9]{32})(?:\s|$)/)?.[1];
  if (!checksum) throw new Error('Geofabrik MD5 응답 형식이 올바르지 않습니다.');
  return checksum.toLowerCase();
}

export async function md5File(filePath) {
  const hash = createHash('md5');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest('hex');
}

async function ensureDiskSpace(directory, minimumFreeBytes) {
  const fileSystem = await statfs(directory);
  const freeBytes = fileSystem.bavail * fileSystem.bsize;
  if (freeBytes < minimumFreeBytes) {
    throw new Error(
      `디스크 여유 공간이 ${formatGiB(freeBytes)}뿐입니다. ` +
      `그래프 생성을 위해 최소 ${formatGiB(minimumFreeBytes)}를 확보하세요.`,
    );
  }
}

async function existingFileMatches(filePath, expectedMd5) {
  try {
    return (await md5File(filePath)) === expectedMd5;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

export async function downloadValhallaData({
  dataDirectory,
  pbfUrl = DEFAULT_PBF_URL,
  fileName = DEFAULT_PBF_NAME,
  fetchImpl = fetch,
  minimumFreeBytes = MINIMUM_FREE_BYTES,
} = {}) {
  if (!dataDirectory) throw new Error('dataDirectory가 필요합니다.');
  validatePbfFileName(fileName);
  await mkdir(dataDirectory, { recursive: true });
  await ensureDiskSpace(dataDirectory, minimumFreeBytes);

  const checksumResponse = await fetchImpl(`${pbfUrl}.md5`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!checksumResponse.ok) {
    throw new Error(`MD5 다운로드 실패: HTTP ${checksumResponse.status}`);
  }
  const expectedMd5 = parseMd5(await checksumResponse.text());
  const targetPath = path.join(dataDirectory, fileName);
  if (await existingFileMatches(targetPath, expectedMd5)) {
    return { downloaded: false, targetPath, md5: expectedMd5 };
  }

  const temporaryPath = `${targetPath}.part-${process.pid}-${randomUUID()}`;
  try {
    const response = await fetchImpl(pbfUrl, { signal: AbortSignal.timeout(30 * 60_000) });
    if (!response.ok || !response.body) {
      throw new Error(`PBF 다운로드 실패: HTTP ${response.status}`);
    }
    await rm(temporaryPath, { force: true });
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temporaryPath, { flags: 'wx' }));
    const actualMd5 = await md5File(temporaryPath);
    if (actualMd5 !== expectedMd5) {
      throw new Error(`PBF MD5 불일치: expected=${expectedMd5}, actual=${actualMd5}`);
    }
    await rename(temporaryPath, targetPath);
    await writeFile(
      path.join(dataDirectory, `${fileName}.metadata.json`),
      `${JSON.stringify({ source: pbfUrl, md5: expectedMd5, downloadedAt: new Date().toISOString() }, null, 2)}\n`,
      'utf8',
    );
    return { downloaded: true, targetPath, md5: expectedMd5 };
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}

async function main() {
  if (!process.argv.includes('--download')) {
    console.error('다운로드하려면 pnpm valhalla:download를 실행하세요.');
    process.exitCode = 1;
    return;
  }

  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dataDirectory = path.join(repositoryRoot, 'infra', 'valhalla', 'data');
  console.log(`OSM 원본 확인 중: ${DEFAULT_PBF_URL}`);
  const result = await downloadValhallaData({ dataDirectory });
  console.log(result.downloaded ? `다운로드 완료: ${result.targetPath}` : `최신 파일 확인: ${result.targetPath}`);
  console.log(`MD5: ${result.md5}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
