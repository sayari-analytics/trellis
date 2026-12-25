import { expect, test } from '@playwright/test'
import { blockExternalRequests, collectErrors, expectDrawn, hex } from './helpers'

test.use({ viewport: { width: 1800, height: 1000 } })

test('react example: <Trellis> binding renders its graph', async ({ page }) => {
  // the example generates a large graph, and a cold vite dep-optimisation pass can take ~20s on CI
  test.setTimeout(90_000)
  await blockExternalRequests(page)
  const errors = collectErrors(page)
  await page.goto('/')

  const canvas = page.locator('#root canvas')
  await expect(canvas).toHaveCount(1)
  // node fill #7A5DC5 (PURPLE in examples/react/src/App.tsx)
  await expectDrawn(page, canvas, hex('#7A5DC5'), 2000, 60_000)

  expect(errors).toEqual([])
})
