import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts', 'mocks/payments-sim/test/**/*.test.ts', 'mocks/push-sink/test/**/*.test.ts', 'mocks/printer-sim/test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['scripts/**/*.ts', 'e2e/helpers/**/*.ts'],
      exclude: ['scripts/run-gen-secrets.ts', 'scripts/run-close-business-day.ts', 'scripts/run-verify-chain.ts', 'scripts/run-gen-rabbit-definitions.ts', 'scripts/run-hook.ts', 'scripts/run-simulate.ts', 'scripts/run-check-suites.ts', 'scripts/run-repo-rules.ts', 'scripts/run-coverage-summary.ts', 'scripts/run-memory.ts', 'scripts/run-route-coverage.ts', 'scripts/run-contract-suites.ts', 'scripts/run-menu.ts', 'scripts/run-handover.ts', 'scripts/run-files.ts'],
      thresholds: { lines: 98, branches: 98, functions: 98, statements: 98 },
    },
  },
});
