import { expect, test } from '@playwright/test'
import { collectErrors, expectDrawn, hex } from './helpers'

test('the built UMD bundle exposes window.trellis and renders a graph', async ({ page }) => {
  const errors = collectErrors(page, [/favicon/])
  await page.goto('/e2e/umd.html')

  await expect.poll(() => page.evaluate(() => (window as any).__trellisRendered === true)).toBe(true)
  expect(
    await page.evaluate(() => {
      const trellis = (window as any).trellis
      return {
        layouts: Object.keys(trellis.layout).sort(),
        renderers: Object.keys(trellis.renderers).sort(),
        react: Object.keys(trellis.bindings.react).sort(),
        native: Object.keys(trellis.bindings.native).sort()
      }
    })
  ).toEqual({
    layouts: ['Cluster', 'Collide', 'Components', 'Fisheye', 'Force', 'Hierarchy'],
    renderers: ['Image', 'WebGL'],
    react: ['Renderer', 'Selection', 'Zoom'],
    native: ['Download', 'Selection', 'Zoom']
  })

  const canvas = page.locator('#graph canvas')
  await expect(canvas).toHaveCount(1)
  // two red nodes of radius 24 ≈ 2 × π × 24² ≈ 3600 px; require a clear majority of that
  await expectDrawn(page, canvas, hex('#ff0000'), 2000)
  // the edge between them
  await expectDrawn(page, canvas, hex('#0000ff'), 40)

  expect(errors).toEqual([])
})
