export function isE2EFeatureEnabled(publicFlag: string | undefined, nativeFlag: unknown) {
  return publicFlag === 'true' && nativeFlag === true;
}

export function resolveRoutingTimeout(
  publicFlag: string | undefined,
  nativeFlag: unknown,
  configuredTimeout: string | undefined,
) {
  if (!isE2EFeatureEnabled(publicFlag, nativeFlag)) return 15_000;
  const parsed = Number(configuredTimeout);
  return Number.isFinite(parsed) && parsed >= 500 ? parsed : 15_000;
}

export function resolveOAuthRedirectScheme(
  defaultScheme: string,
  publicFlag: string | undefined,
  nativeFlag: unknown,
  configuredScheme: unknown,
) {
  if (!isE2EFeatureEnabled(publicFlag, nativeFlag)) return defaultScheme;
  return typeof configuredScheme === 'string' && configuredScheme.length > 0
    ? configuredScheme
    : `${defaultScheme}e2e`;
}
