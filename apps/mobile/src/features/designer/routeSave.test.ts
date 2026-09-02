import type { RouteCandidate } from '@veloway/domain';
import { describe, expect, it } from 'vitest';
import {
  buildSaveRoutePayload,
  createGpxCacheFilename,
  createDefaultRouteSaveForm,
  suggestDifficulty,
  validateRouteSaveForm,
  type RouteSaveForm,
} from './routeSave';

const candidate: RouteCandidate = {
  id: 'candidate-1',
  geometry: { type: 'LineString', coordinates: [[126.97, 37.56], [127.04, 37.54]] },
  distanceMeters: 10_000,
  durationSeconds: 2_400,
  ascentMeters: 220,
  pavedRatio: 0.9,
  cyclewayRatio: 0.7,
  safetyScore: 82,
  dataConfidence: 'high',
  warnings: [],
  graphVersion: 'local-osm',
};

const validForm: RouteSaveForm = {
  name: ' 한강 퇴근 코스 ',
  description: ' 야간 라이딩 ',
  difficulty: 'moderate',
  visibility: 'private',
  tagsText: '한강, 야간, 한강,  ',
};

describe('route save form', () => {
  it('keeps server-provided candidate IDs inside one safe GPX cache filename', () => {
    expect(createGpxCacheFilename('../../private/session')).toBe('ridekorea-route-______private_session.gpx');
    expect(createGpxCacheFilename('')).toBe('ridekorea-route-route.gpx');
    expect(createGpxCacheFilename('a'.repeat(100))).toBe(`ridekorea-route-${'a'.repeat(64)}.gpx`);
  });

  it('suggests difficulty at the ascent boundaries', () => {
    expect(suggestDifficulty(200)).toBe('easy');
    expect(suggestDifficulty(201)).toBe('moderate');
    expect(suggestDifficulty(500)).toBe('moderate');
    expect(suggestDifficulty(501)).toBe('hard');
  });

  it('creates a private default using the selected preset and ascent', () => {
    expect(createDefaultRouteSaveForm('안전', candidate)).toEqual({
      name: '나의 안전 코스',
      description: '',
      difficulty: 'moderate',
      visibility: 'private',
      tagsText: '',
    });
  });

  it('trims fields and removes duplicate tags', () => {
    expect(validateRouteSaveForm(validForm)).toEqual({
      ok: true,
      value: {
        name: '한강 퇴근 코스',
        description: '야간 라이딩',
        difficulty: 'moderate',
        visibility: 'private',
        tags: ['한강', '야간'],
      },
    });
  });

  it('rejects missing names and excessive tags', () => {
    expect(validateRouteSaveForm({ ...validForm, name: '   ' })).toEqual({
      ok: false,
      message: '코스 이름을 입력해 주세요.',
    });
    expect(validateRouteSaveForm({ ...validForm, tagsText: Array.from({ length: 11 }, (_, index) => `태그${index}`).join(',') })).toEqual({
      ok: false,
      message: '태그는 최대 10개까지 입력할 수 있습니다.',
    });
  });

  it('builds the RPC payload from normalized user input and route data', () => {
    const validation = validateRouteSaveForm(validForm);
    if (!validation.ok) throw new Error(validation.message);

    const waypoints = [{ latitude: 37.56, longitude: 126.97 }, { latitude: 37.54, longitude: 127.04 }];
    expect(buildSaveRoutePayload({ form: validation.value, candidate, preset: 'safer', waypoints })).toMatchObject({
      name: '한강 퇴근 코스',
      tags: ['한강', '야간'],
      preset: 'safer',
      geometry: candidate.geometry,
      waypoints,
      stats: candidate,
    });
  });

  it('preserves draft visibility in the RPC payload', () => {
    const validation = validateRouteSaveForm({ ...validForm, visibility: 'draft' });
    if (!validation.ok) throw new Error(validation.message);

    expect(buildSaveRoutePayload({
      form: validation.value,
      candidate,
      preset: 'balanced',
      waypoints: [{ latitude: 37.56, longitude: 126.97 }, { latitude: 37.54, longitude: 127.04 }],
    }).visibility).toBe('draft');
  });
});
