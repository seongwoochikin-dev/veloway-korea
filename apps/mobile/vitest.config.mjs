import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/**/*.d.ts'],
      thresholds: {
        // Ratchet these floors to the checked-in baseline. New feature code
        // must add tests instead of silently lowering mobile coverage.
        statements: 39,
        branches: 32,
        functions: 31,
        lines: 42,
      },
    },
  },
});
