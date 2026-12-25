import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

/**
 * Browser <script> bundle (dist/index.umd.js), the one unpkg serves per the README. src/index.umd.ts assigns
 * window.trellis itself, so this is an IIFE with every dependency (pixi, d3, react) bundled in. Runs after
 * build:tsc, so it must not empty dist/.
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
  },
  // library mode leaves process.env.NODE_ENV in place, and the bundled react reads it at load time
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: true,
    target: 'es2015',
    lib: {
      entry: fileURLToPath(new URL('./src/index.umd.ts', import.meta.url)),
      name: 'trellis',
      formats: ['iife'],
      fileName: () => 'index.umd.js'
    }
  }
})
