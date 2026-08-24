import type { Coordinate, RouteCandidate } from './contracts.js';

const escapeXml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

export function serializeGpx(
  name: string,
  candidate: Pick<RouteCandidate, 'geometry'>,
  elevations?: readonly number[],
): string {
  const points = candidate.geometry.coordinates
    .map(([longitude, latitude], index) => {
      const elevation = elevations?.[index];
      return `      <trkpt lat="${latitude}" lon="${longitude}">${
        elevation === undefined ? '' : `<ele>${elevation}</ele>`
      }</trkpt>`;
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="VeloWay Korea" xmlns="http://www.topografix.com/GPX/1/1">',
    `  <metadata><name>${escapeXml(name)}</name></metadata>`,
    '  <trk>',
    `    <name>${escapeXml(name)}</name>`,
    '    <trkseg>',
    points,
    '    </trkseg>',
    '  </trk>',
    '</gpx>',
  ].join('\n');
}

export function lineStringToCoordinates(candidate: RouteCandidate): Coordinate[] {
  return candidate.geometry.coordinates.map(([longitude, latitude]) => ({ latitude, longitude }));
}
