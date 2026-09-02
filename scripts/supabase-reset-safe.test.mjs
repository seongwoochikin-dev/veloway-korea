import { describe, expect, it, vi } from 'vitest';
import { resetLocalSupabase } from './supabase-reset-safe.mjs';

describe('Supabase reset recovery', () => {
  it('retries one transient container failure and then succeeds', async () => {
    const execute = vi
      .fn()
      .mockReturnValueOnce({ status: 1, stdout: '', stderr: 'error running container' })
      .mockReturnValueOnce({ status: 0, stdout: 'reset complete', stderr: '' });
    const pause = vi.fn().mockResolvedValue(undefined);
    const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };

    await resetLocalSupabase({ execute, pause, logger });

    expect(execute).toHaveBeenCalledTimes(2);
    expect(pause).toHaveBeenCalledWith(3_000);
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('redacts secrets before reporting a repeated failure', async () => {
    const execute = vi.fn().mockReturnValue({
      status: 1,
      stdout: '',
      stderr: 'failed SERVICE_ROLE_KEY="sb_secret_do-not-print"',
    });
    const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };

    await expect(
      resetLocalSupabase({ execute, pause: vi.fn().mockResolvedValue(undefined), logger }),
    ).rejects.toThrow('2회 시도');

    expect(logger.error).toHaveBeenCalledOnce();
    expect(logger.error.mock.calls[0][0]).not.toContain('sb_secret_do-not-print');
  });
});
