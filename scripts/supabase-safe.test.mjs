import { describe, expect, it } from 'vitest';
import { sanitizeSupabaseOutput } from './supabase-safe.mjs';

describe('Supabase CLI log redaction', () => {
  it('removes secret keys and JWTs while keeping useful errors', () => {
    const output = sanitizeSupabaseOutput(
      'connection failed SECRET_KEY="sb_secret_abc123" SERVICE_ROLE_KEY="eyJaaaaaaaaaaaaaaaaaaaa.eyJbbbbbbbbbbbbbbbbbbbb.cccccccccc"',
    );
    expect(output).toContain('connection failed');
    expect(output).not.toContain('sb_secret_abc123');
    expect(output).not.toContain('eyJaaaaaaaa');
  });
});
