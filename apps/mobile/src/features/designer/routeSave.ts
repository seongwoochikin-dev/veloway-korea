import type { Coordinate, RouteCandidate, RoutePreset } from '@veloway/domain';

export type RouteDifficulty = 'easy' | 'moderate' | 'hard';
export type RouteVisibility = 'draft' | 'private' | 'public';

export interface RouteSaveForm {
  name: string;
  description: string;
  difficulty: RouteDifficulty;
  visibility: RouteVisibility;
  tagsText: string;
}

export interface NormalizedRouteSaveForm extends Omit<RouteSaveForm, 'tagsText'> {
  tags: string[];
}

export type RouteSaveValidation =
  | { ok: true; value: NormalizedRouteSaveForm }
  | { ok: false; message: string };

const MAX_NAME_LENGTH = 80;
const MAX_DESCRIPTION_LENGTH = 2_000;
const MAX_TAG_COUNT = 10;
const MAX_TAG_LENGTH = 24;

export function createGpxCacheFilename(candidateId: string) {
  const safeId = candidateId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'route';
  return `ridekorea-route-${safeId}.gpx`;
}

export function suggestDifficulty(ascentMeters: number): RouteDifficulty {
  if (ascentMeters > 500) return 'hard';
  if (ascentMeters > 200) return 'moderate';
  return 'easy';
}

export function createDefaultRouteSaveForm(
  presetLabel: string,
  candidate: RouteCandidate,
): RouteSaveForm {
  return {
    name: `나의 ${presetLabel} 코스`,
    description: '',
    difficulty: suggestDifficulty(candidate.ascentMeters),
    visibility: 'private',
    tagsText: '',
  };
}

export function validateRouteSaveForm(form: RouteSaveForm): RouteSaveValidation {
  const name = form.name.trim();
  const description = form.description.trim();

  if (!name) return { ok: false, message: '코스 이름을 입력해 주세요.' };
  if (name.length > MAX_NAME_LENGTH) {
    return { ok: false, message: `코스 이름은 ${MAX_NAME_LENGTH}자 이하로 입력해 주세요.` };
  }
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    return { ok: false, message: `설명은 ${MAX_DESCRIPTION_LENGTH.toLocaleString('ko-KR')}자 이하로 입력해 주세요.` };
  }

  const tags = [...new Set(form.tagsText.split(',').map((tag) => tag.trim()).filter(Boolean))];
  if (tags.length > MAX_TAG_COUNT) {
    return { ok: false, message: `태그는 최대 ${MAX_TAG_COUNT}개까지 입력할 수 있습니다.` };
  }
  if (tags.some((tag) => tag.length > MAX_TAG_LENGTH)) {
    return { ok: false, message: `태그 하나는 ${MAX_TAG_LENGTH}자 이하로 입력해 주세요.` };
  }

  return {
    ok: true,
    value: {
      name,
      description,
      difficulty: form.difficulty,
      visibility: form.visibility,
      tags,
    },
  };
}

export function buildSaveRoutePayload(input: {
  form: NormalizedRouteSaveForm;
  candidate: RouteCandidate;
  preset: RoutePreset;
  waypoints: Coordinate[];
}) {
  const { form, candidate, preset, waypoints } = input;
  return {
    ...form,
    preset,
    geometry: candidate.geometry,
    waypoints,
    stats: candidate,
  };
}
