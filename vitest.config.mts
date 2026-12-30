import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      'claude-code/testing': `${import.meta.dirname}/harness/testing-shim.ts`,
    },
  },
  test: {
    include: ['tests/*.test.ts', 'harness/*.vitest.ts'],
    // Needs the real plugin host, so only `claude plugin test` runs it.
    exclude: [...configDefaults.exclude, 'tests/hook-assistant.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['hooks/**/*.ts'],
      reporter: ['text'],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
  },
})
