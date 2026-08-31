import { describe, expect, it } from 'vitest';
import { parseSupabaseStatus } from './e2e-seed.mjs';

describe('local E2E Supabase status', () => {
  it('extracts only the values needed by the seed runner', () => {
    expect(parseSupabaseStatus('API_URL="http://127.0.0.1:54321"\nPUBLISHABLE_KEY="pub"\nSECRET_KEY="secret"\n'))
      .toEqual({ apiUrl: 'http://127.0.0.1:54321', publishableKey: 'pub', secretKey: 'secret' });
  });

  it('supports legacy local key names without logging them', () => {
    expect(parseSupabaseStatus('API_URL=http://local\nANON_KEY=anon\nSERVICE_ROLE_KEY=role\n'))
      .toMatchObject({ publishableKey: 'anon', secretKey: 'role' });
  });

  it('rejects incomplete status output', () => {
    expect(() => parseSupabaseStatus('API_URL=http://local')).toThrow(/찾지 못했습니다/);
  });
});
