export function normalizeSignInEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('이메일 주소를 확인해 주세요.');
  }
  return email;
}

export function emailAuthErrorMessage(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') {
    return '메일 요청이 많아요. 잠시 후 다시 시도해 주세요.';
  }
  if (code === 'email_address_not_authorized' || code === 'email_address_not_allowed') {
    return '메일 발송 설정을 준비 중이에요. Google 로그인을 이용해 주세요.';
  }
  return '메일을 보내지 못했어요. 연결을 확인하고 다시 시도해 주세요.';
}

// The browser callback and native route can receive the same one-time code.
// Share their result without spending that code twice. Keep only a few in memory.
export class AuthCodeExchange {
  private requests = new Map<string, Promise<void>>();

  constructor(private readonly exchange: (code: string, flowId?: string) => Promise<void>) {}

  run(code: string, flowId?: string): Promise<void> {
    const key = JSON.stringify([code, flowId]);
    const existing = this.requests.get(key);
    if (existing) return existing;
    const request = Promise.resolve().then(() => this.exchange(code, flowId));
    this.requests.set(key, request);
    if (this.requests.size > 8) this.requests.delete(this.requests.keys().next().value!);
    return request;
  }
}
