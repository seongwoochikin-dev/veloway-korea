import type { Coordinate, RouteCandidate } from './contracts.js';

const EARTH_RADIUS_METERS = 6_371_000;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

export function haversineDistance(a: Coordinate, b: Coordinate): number {
  const latitudeDelta = radians(b.latitude - a.latitude);
  const longitudeDelta = radians(b.longitude - a.longitude);
  const startLatitude = radians(a.latitude);
  const endLatitude = radians(b.latitude);
  const value =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(startLatitude) * Math.cos(endLatitude) * Math.sin(longitudeDelta / 2) ** 2;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(value));
}

export function calculateAscent(elevations: readonly number[]): number {
  let ascent = 0;
  for (let index = 1; index < elevations.length; index += 1) {
    const previous = elevations[index - 1];
    const current = elevations[index];
    if (previous === undefined || current === undefined) continue;
    const delta = current - previous;
    if (delta > 1) ascent += delta;
  }
  return Math.round(ascent);
}

function sampledCells(candidate: RouteCandidate, precision = 4): Set<string> {
  return new Set(
    candidate.geometry.coordinates.map(([longitude, latitude]) =>
      `${latitude.toFixed(precision)}:${longitude.toFixed(precision)}`,
    ),
  );
}

export function routeOverlap(a: RouteCandidate, b: RouteCandidate): number {
  const aCells = sampledCells(a);
  const bCells = sampledCells(b);
  let intersection = 0;
  for (const cell of aCells) if (bCells.has(cell)) intersection += 1;
  const union = new Set([...aCells, ...bCells]).size;
  return union === 0 ? 1 : intersection / union;
}

export function removeDuplicateCandidates(
  candidates: readonly RouteCandidate[],
  maximumOverlap = 0.85,
): RouteCandidate[] {
  const unique: RouteCandidate[] = [];
  for (const candidate of candidates) {
    if (unique.every((existing) => routeOverlap(existing, candidate) < maximumOverlap)) {
      unique.push(candidate);
    }
  }
  return unique;
}
