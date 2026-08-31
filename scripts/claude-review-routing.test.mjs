import { describe, expect, it } from 'vitest';
import {
  classifyReview,
  modelMatches,
  primaryModelFromEnvelope,
  redactReviewDiff,
  reviewBlocks,
  reviewResultFromEnvelope,
  selectReviewProfile,
} from './claude-review-routing.mjs';

describe('Claude review model routing', () => {
  it.each([
    'supabase/migrations/20260824010000_initial_schema.sql',
    'supabase/config.toml',
    'services/routing-gateway/src/server.ts',
    'apps/mobile/src/auth/AuthProvider.tsx',
    'apps/mobile/src/lib/supabase.ts',
    'apps/admin/src/lib/supabase.ts',
    'apps/admin/src/actions.ts',
    'apps/admin/src/app/(dashboard)/reports/actions.ts',
    'apps/admin/src/middleware.ts',
    'apps/mobile/app/(auth)/sign-in.tsx',
    'packages/domain/src/gpx/writer.ts',
    '.github/workflows/ci.yml',
    'scripts/valhalla-data.mjs',
    'pnpm-lock.yaml',
  ])('routes security-sensitive file %s to Opus 5', (file) => {
    expect(selectReviewProfile([file], {})).toEqual({
      tier: 'critical',
      model: 'claude-opus-5',
      effort: 'high',
    });
  });

  it('routes documentation-only changes to Haiku', () => {
    expect(selectReviewProfile(['README.md', 'docs/architecture.md'], {})).toEqual({
      tier: 'fast',
      model: 'haiku',
      effort: 'low',
    });
  });

  it('routes routine application changes to Sonnet', () => {
    expect(selectReviewProfile(['apps/mobile/src/theme.ts'], {})).toEqual({
      tier: 'standard',
      model: 'sonnet',
      effort: 'medium',
    });
  });

  it('lets a human force the critical tier', () => {
    expect(classifyReview(['README.md'], 'critical')).toBe('critical');
  });

  it.each(['fast', 'standard'])('does not let REVIEW_TIER=%s downgrade a critical change', (tier) => {
    expect(classifyReview(['supabase/config.toml'], tier)).toBe('critical');
  });

  it('raises a mixed documentation and security change to critical', () => {
    expect(classifyReview(['README.md', 'supabase/config.toml'])).toBe('critical');
  });

  it('defaults an empty change set to standard instead of fast', () => {
    expect(classifyReview([])).toBe('standard');
  });

  it('rejects unknown tiers instead of silently downgrading', () => {
    expect(() => classifyReview(['README.md'], 'cheap')).toThrow(/REVIEW_TIER/);
    expect(() => classifyReview(['README.md'], 'constructor')).toThrow(/REVIEW_TIER/);
  });

  it('rejects model and effort overrides for critical reviews', () => {
    expect(() => selectReviewProfile(['supabase/config.toml'], { REVIEW_MODEL: 'haiku' })).toThrow(/Opus/i);
    expect(() => selectReviewProfile(['supabase/config.toml'], { REVIEW_EFFORT: 'low' })).toThrow(/high effort/i);
  });

  it('recognizes the actual primary model returned by Claude CLI', () => {
    expect(modelMatches('claude-opus-5', 'claude-opus-5')).toBe(true);
    expect(modelMatches('claude-opus-5', 'claude-opus-5-20260201')).toBe(true);
    expect(modelMatches('sonnet', 'claude-sonnet-4-6')).toBe(true);
    expect(modelMatches('haiku', 'claude-opus-5')).toBe(false);
    expect(modelMatches('a', 'claude-haiku-4-5')).toBe(false);
  });

  it('prefers an explicit model and otherwise finds the main token-producing model', () => {
    expect(primaryModelFromEnvelope({ model: 'claude-opus-5', modelUsage: {} })).toBe('claude-opus-5');
    expect(primaryModelFromEnvelope({
      modelUsage: {
        'claude-haiku-4-5': { outputTokens: 12 },
        'claude-opus-5': { outputTokens: 8000 },
      },
    })).toBe('claude-opus-5');
    expect(primaryModelFromEnvelope({})).toBeNull();
  });

  it('redacts supported secret patterns before review transmission', () => {
    const diff = [
      '+SUPABASE_SECRET=sb_secret_abcdefghijklmnopqrstuvwxyz',
      '+AUTH_TOKEN=eyJabcdefghijklmnopqrstuvwxyz.ABCDEFGHIJKLMNOPQRSTUVWXYZ.abcdefghijklmno',
      '+PRIVATE_KEY=do-not-send',
      '+ANTHROPIC=sk-ant-abcdefghijklmnopqrstuvwxyz123456',
      '+AWS=AKIAABCDEFGHIJKLMNOP',
      '+GITHUB=ghp_abcdefghijklmnopqrstuvwxyz',
      '+-----BEGIN PRIVATE KEY-----\n+secret-material\n+-----END PRIVATE KEY-----',
    ].join('\n');
    const redacted = redactReviewDiff(diff);
    expect(redacted).not.toContain('sb_secret_');
    expect(redacted).not.toContain('eyJabcdefghijklmnopqrstuvwxyz');
    expect(redacted).not.toContain('do-not-send');
    expect(redacted).not.toContain('sk-ant-');
    expect(redacted).not.toContain('AKIAABCDEFGHIJKLMNOP');
    expect(redacted).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz');
    expect(redacted).not.toContain('secret-material');
  });

  it('parses the JSON verdict inside the Claude CLI envelope', () => {
    const review = { verdict: 'pass', findings: [], test_gaps: [], summary: 'ok' };
    expect(reviewResultFromEnvelope({ result: JSON.stringify(review) })).toEqual(review);
    expect(reviewBlocks(review)).toBe(false);
  });

  it('blocks changes_requested and P0/P1 findings', () => {
    const base = { verdict: 'pass', findings: [], test_gaps: [], summary: 'review' };
    expect(reviewBlocks({ ...base, verdict: 'changes_requested' })).toBe(true);
    expect(reviewBlocks({ ...base, findings: [{ severity: 'P1' }] })).toBe(true);
  });

  it('rejects malformed structured review output', () => {
    expect(() => reviewResultFromEnvelope({ result: '{bad' })).toThrow(/valid JSON/);
    expect(() => reviewResultFromEnvelope({ result: JSON.stringify({ verdict: 'pass' }) })).toThrow(/contract/);
  });
});
