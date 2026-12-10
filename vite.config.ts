/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import netlify from '@netlify/vite-plugin'

export default defineConfig({
  plugins: [react(), netlify()],
  test: {
    // Each server test file starts its own small Postgres and runs every
    // migration. On a busy machine that can pass 10 seconds, so allow 30.
    hookTimeout: 30_000,
    // A server test can wait its turn behind hundreds of others on a full
    // run; 5 seconds gave false alarms, so each test may take up to 20.
    testTimeout: 20_000,
  },
})
