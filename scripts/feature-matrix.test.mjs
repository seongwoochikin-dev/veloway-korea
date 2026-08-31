import { describe, expect, it } from 'vitest';
import { loadAndValidateFeatureMatrix, validateFeatureMatrix } from './feature-matrix.mjs';

describe('feature test matrix', () => {
  it('keeps every committed feature connected to existing evidence', () => {
    expect(loadAndValidateFeatureMatrix().errors).toEqual([]);
  });

  it('rejects duplicate ids, missing failures, and missing evidence', () => {
    const errors = validateFeatureMatrix({
      version: 1,
      features: [
        { id: 'same', title: 'one', automated: ['missing.test.ts'], live: [], manual: [], failureCases: [] },
        { id: 'same', title: 'two', automated: [], live: [], manual: ['check'], failureCases: ['failure'] },
      ],
    });
    expect(errors.join('\n')).toMatch(/중복 id/);
    expect(errors.join('\n')).toMatch(/실패 사례/);
    expect(errors.join('\n')).toMatch(/찾을 수 없습니다/);
  });
});
