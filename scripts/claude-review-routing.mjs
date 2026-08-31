const CRITICAL_PATHS = [
  /^supabase\//,
  /^services\/routing-gateway\//,
  /^infra\/valhalla\//,
  /^packages\/domain\/src\/(contracts|geo|gpx)(\/|\.)/,
  /^apps\/mobile\/src\/(auth|maps|routing)\//,
  /^apps\/mobile\/src\/lib\/supabase(\/|\.)/,
  /^apps\/mobile\/app\.config\./,
  /^apps\/admin\/src\/lib\/supabase(\/|\.)/,
  /^apps\/admin\/src\/proxy(\/|\.)/,
  /^apps\/admin\/src\/.*actions\.[cm]?[jt]sx?$/,
  /(^|\/)middleware\.[cm]?[jt]sx?$/,
  /^\.github\/workflows\//,
  /(^|\/)\(?(auth|authorization|security|supabase|rls|storage|migration|moderation|delete-account)\)?(\/|\.|$)/,
  /^scripts\/claude-review/,
  /^scripts\/valhalla-/,
  /(^|\/)(package\.json|pnpm-lock\.yaml|CLAUDE\.md)$/,
];

const FAST_PATHS = [
  /(^|\/)(README|CHANGELOG|CONTRIBUTING)\.md$/i,
  /^docs\/.*\.md$/i,
  /^\.github\/pull_request_template\.md$/i,
];

export const REVIEW_PROFILES = {
  critical: { model: 'claude-opus-5', effort: 'high' },
  standard: { model: 'sonnet', effort: 'medium' },
  fast: { model: 'haiku', effort: 'low' },
};

const TIER_RANK = { fast: 0, standard: 1, critical: 2 };

function automaticTier(files) {
  if (files.some((path) => CRITICAL_PATHS.some((pattern) => pattern.test(path)))) return 'critical';
  if (files.length > 0 && files.every((path) => FAST_PATHS.some((pattern) => pattern.test(path)))) return 'fast';
  return 'standard';
}

export function classifyReview(files, forcedTier) {
  if (forcedTier) {
    if (!Object.hasOwn(REVIEW_PROFILES, forcedTier)) {
      throw new Error(`REVIEW_TIER must be one of: ${Object.keys(REVIEW_PROFILES).join(', ')}`);
    }
  }
  const automatic = automaticTier(files);
  if (!forcedTier || TIER_RANK[forcedTier] <= TIER_RANK[automatic]) return automatic;
  return forcedTier;
}

export function selectReviewProfile(files, env = process.env) {
  const tier = classifyReview(files, env.REVIEW_TIER);
  const defaults = REVIEW_PROFILES[tier];
  if (tier === 'critical') {
    if (env.REVIEW_MODEL && env.REVIEW_MODEL !== defaults.model) {
      throw new Error('Critical reviews must use claude-opus-5; REVIEW_MODEL cannot downgrade them');
    }
    if (env.REVIEW_EFFORT && env.REVIEW_EFFORT !== defaults.effort) {
      throw new Error('Critical reviews must use high effort; REVIEW_EFFORT cannot override them');
    }
  }
  return {
    tier,
    model: env.REVIEW_MODEL || defaults.model,
    effort: env.REVIEW_EFFORT || defaults.effort,
  };
}

export function modelMatches(requestedModel, actualModel) {
  if (requestedModel.startsWith('claude-')) {
    return requestedModel === actualModel || actualModel.startsWith(`${requestedModel}-`);
  }
  if (!['opus', 'sonnet', 'haiku'].includes(requestedModel)) return false;
  return new RegExp(`(^|-)${requestedModel}(-|$)`).test(actualModel);
}

export function primaryModelFromEnvelope(envelope) {
  if (typeof envelope?.model === 'string') return envelope.model;
  const usageEntries = Object.entries(envelope?.modelUsage ?? {});
  return usageEntries.sort((left, right) =>
    Number(right[1]?.outputTokens ?? 0) - Number(left[1]?.outputTokens ?? 0)
  )[0]?.[0] ?? null;
}

export function reviewResultFromEnvelope(envelope) {
  let result = envelope?.result ?? envelope?.structured_output;
  if (typeof result === 'string') {
    const fenced = result.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? result;
    try {
      result = JSON.parse(fenced.trim());
    } catch {
      throw new Error('Claude review result is not valid JSON');
    }
  }
  if (!result || typeof result !== 'object') throw new Error('Claude review result is missing');
  if (!['pass', 'changes_requested'].includes(result.verdict)) throw new Error('Claude review verdict is invalid');
  if (!Array.isArray(result.findings) || !Array.isArray(result.test_gaps) || typeof result.summary !== 'string') {
    throw new Error('Claude review result does not match the contract');
  }
  for (const finding of result.findings) {
    if (!['P0', 'P1', 'P2', 'P3'].includes(finding?.severity)) throw new Error('Claude review finding severity is invalid');
  }
  return result;
}

export function reviewBlocks(result) {
  return result.verdict === 'changes_requested' || result.findings.some((finding) => ['P0', 'P1'].includes(finding.severity));
}

export function redactReviewDiff(diff) {
  return diff
    .replace(/(sb_(?:secret|publishable)_[A-Za-z0-9_-]+)/g, '[REDACTED_SUPABASE_KEY]')
    .replace(/sk-ant-[A-Za-z0-9_-]{20,}/g, '[REDACTED_ANTHROPIC_KEY]')
    .replace(/AKIA[0-9A-Z]{16}/g, '[REDACTED_AWS_KEY]')
    .replace(/gh[pousr]_[A-Za-z0-9]{20,}/g, '[REDACTED_GITHUB_TOKEN]')
    .replace(/(eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,})/g, '[REDACTED_JWT]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
    .replace(/^([+-]\s*["']?(?=[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PRIVATE_KEY))[A-Z][A-Z0-9_]*["']?\s*[:=]\s*).{8,}$/gim, '$1[REDACTED]');
}
