import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1200 },
  // The time limit only ends a test that hangs. It is long, so that a busy computer gets the same results.
  test: { include: ['tests/**/*.test.ts'], environment: 'node', silent: false, testTimeout: 600_000, hookTimeout: 600_000 },
})
