import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

/**
 * Dev server / static build for the HTML pages that import src/ directly (docs-src/, perf/). The page directory is
 * passed as vite's root on the command line, e.g. `vite --config vite.site.config.ts docs-src`.
 */
export default defineConfig({
  resolve: {
    alias: [
      {
        // src/layout/hierarchy/tree/index.js deep-imports d3-hierarchy internals that its `exports` map blocks
        find: 'd3-hierarchy/src/hierarchy',
        replacement: fileURLToPath(new URL('./node_modules/d3-hierarchy/src/hierarchy/index.js', import.meta.url))
      }
    ]
  }
})
