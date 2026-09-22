import { describe, expect, it, vi } from 'vitest';
import { AuthCodeExchange, emailAuthErrorMessage, normalizeSignInEmail } from './emailAuth';

describe('email sign-in', () => {
  it('normalizes pasted addresses without changing plus aliases', () => {
    expect(normalizeSignInEmail('  Rider+beta@Example.COM ')).toBe('rider+beta@example.com');
  });

  it.each(['', 'rider', 'rider@', 'rider@example', 'two people@example.com', 'rider@@example.com'])('rejects invalid input before sending: %s', (input) => {
    expect(() => normalizeSignInEmail(input)).toThrow('이메일 주소');
  });

  it('explains delivery restrictions without displaying server details', () => {
    expect(emailAuthErrorMessage({ code: 'email_address_not_authorized', message: 'private server detail' })).toContain('Google');
    expect(emailAuthErrorMessage({ code: 'over_email_send_rate_limit' })).toContain('잠시 후');
    expect(emailAuthErrorMessage(new Error('private server detail'))).not.toContain('private');
  });
});

describe('one-time callback exchange', () => {
  it('shares concurrent browser and native callbacks and keeps the completed result', async () => {
    let finish!: () => void;
    const exchange = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const callbacks = new AuthCodeExchange(exchange);
    const browser = callbacks.run('one-time-code');
    const native = callbacks.run('one-time-code');
    expect(native).toBe(browser);
    await Promise.resolve();
    finish();
    await Promise.all([browser, native]);
    await callbacks.run('one-time-code');
    expect(exchange).toHaveBeenCalledTimes(1);
  });

  it('does not reuse a failed code, while a newly requested link can succeed', async () => {
    const exchange = vi.fn().mockRejectedValueOnce(new Error('expired')).mockResolvedValueOnce(undefined);
    const callbacks = new AuthCodeExchange(exchange);
    await expect(callbacks.run('old')).rejects.toThrow('expired');
    await expect(callbacks.run('old')).rejects.toThrow('expired');
    await expect(callbacks.run('new')).resolves.toBeUndefined();
    expect(exchange).toHaveBeenCalledTimes(2);
  });

  it('passes the PKCE flow identifier through without mixing flows', async () => {
    const exchange = vi.fn().mockResolvedValue(undefined);
    const callbacks = new AuthCodeExchange(exchange);
    await callbacks.run('code', 'flow-a');
    await callbacks.run('code', 'flow-b');
    expect(exchange.mock.calls).toEqual([['code', 'flow-a'], ['code', 'flow-b']]);
  });
});
