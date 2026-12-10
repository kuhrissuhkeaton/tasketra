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
  },
})
