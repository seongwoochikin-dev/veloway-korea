import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_MATRIX_PATH = path.join(ROOT, 'docs', 'testing', 'feature-matrix.json');

export function validateFeatureMatrix(matrix, root = ROOT) {
  const errors = [];
  if (matrix?.version !== 1) errors.push('version은 1이어야 합니다.');
  if (!Array.isArray(matrix?.features) || matrix.features.length === 0) {
    errors.push('features가 비어 있습니다.');
    return errors;
  }
  const ids = new Set();
  for (const [index, feature] of matrix.features.entries()) {
    const label = feature?.id || `index ${index}`;
    if (typeof feature?.id !== 'string' || !/^[a-z0-9-]+$/.test(feature.id)) errors.push(`${label}: id 형식 오류`);
    if (ids.has(feature?.id)) errors.push(`${label}: 중복 id`);
    ids.add(feature?.id);
    if (typeof feature?.title !== 'string' || feature.title.trim().length === 0) errors.push(`${label}: title 누락`);
    for (const key of ['automated', 'live', 'manual', 'failureCases']) {
      if (!Array.isArray(feature?.[key])) errors.push(`${label}: ${key}는 배열이어야 합니다.`);
    }
    if ([...(feature?.automated ?? []), ...(feature?.live ?? []), ...(feature?.manual ?? [])].length === 0) {
      errors.push(`${label}: 검증 근거가 없습니다.`);
    }
    if ((feature?.failureCases ?? []).length === 0) errors.push(`${label}: 실패 사례가 없습니다.`);
    for (const evidence of [...(feature?.automated ?? []), ...(feature?.live ?? [])]) {
      if (typeof evidence !== 'string' || !existsSync(path.join(root, evidence))) {
        errors.push(`${label}: 근거 파일을 찾을 수 없습니다: ${String(evidence)}`);
      }
    }
  }
  return errors;
}

export function loadAndValidateFeatureMatrix(filePath = DEFAULT_MATRIX_PATH) {
  const matrix = JSON.parse(readFileSync(filePath, 'utf8'));
  return { matrix, errors: validateFeatureMatrix(matrix) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { matrix, errors } = loadAndValidateFeatureMatrix();
  if (errors.length > 0) {
    for (const error of errors) console.error(`✗ ${error}`);
    process.exitCode = 1;
  } else {
    console.log(`✓ 기능 테스트 매트릭스: ${matrix.features.length}개 기능 모두 검증 근거와 실패 사례 보유`);
  }
}
