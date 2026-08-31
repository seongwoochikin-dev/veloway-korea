import { describe, expect, it } from 'vitest';
import { hashReviewInput } from './claude-review-changed.mjs';

describe('Claude changed-review cache key', () => {
  it('is stable for the same input and changes with the diff', () => {
    expect(hashReviewInput(['base', 'head', 'diff'])).toBe(hashReviewInput(['base', 'head', 'diff']));
    expect(hashReviewInput(['base', 'head', 'diff'])).not.toBe(hashReviewInput(['base', 'head', 'different']));
  });
});
