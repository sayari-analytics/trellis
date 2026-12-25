/// <reference types="vitest" />
/// <reference types="vite/client" />

import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  resolve: {
    alias: [
      {
        // src/layout/hierarchy/tree/index.js deep-imports d3-hierarchy internals, which d3-hierarchy's
        // `exports` map blocks under Vite (Parcel, used for the real build, tolerates it)
        find: 'd3-hierarchy/src/hierarchy',
        replacement: fileURLToPath(new URL('./node_modules/d3-hierarchy/src/hierarchy/index.js', import.meta.url))
      }
    ]
  },
  test: {
    globals: true,
    environment: 'happy-dom'
  }
})
