import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Wall-clock performance benchmarks kept out of the default unit suite to
// avoid CI CPU-jitter flakiness. Run explicitly via `npm run test:perf`.
export default defineConfig({
  plugins: [react()],
  define: { __DEMO__: false },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.perf.test.{ts,tsx}'],
  },
})
