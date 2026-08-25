import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('routing gateway config', () => {
  it('uses Valhalla by default', () => {
    expect(loadConfig({ AUTH_REQUIRED: 'false', NODE_ENV: 'test' }).ROUTING_PROVIDER).toBe('valhalla');
  });

  it('allows the mock provider only outside production', () => {
    expect(
      loadConfig({ AUTH_REQUIRED: 'false', ROUTING_PROVIDER: 'mock', NODE_ENV: 'development' })
        .ROUTING_PROVIDER,
    ).toBe('mock');

    expect(() =>
      loadConfig({ AUTH_REQUIRED: 'false', ROUTING_PROVIDER: 'mock', NODE_ENV: 'production' }),
    ).toThrow('only in development or test');
    expect(() => loadConfig({ AUTH_REQUIRED: 'false', ROUTING_PROVIDER: 'mock' })).toThrow(
      'only in development or test',
    );
  });

  it('does not allow production to disable authentication', () => {
    expect(() => loadConfig({ AUTH_REQUIRED: 'false', NODE_ENV: 'production' })).toThrow(
      'AUTH_REQUIRED=false is allowed only in development or test',
    );
  });
});
