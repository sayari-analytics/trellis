import { expect, test } from '@playwright/test'
import { blockExternalRequests, collectErrors, expectDrawn, hex } from './helpers'

test.use({ viewport: { width: 1400, height: 800 } })

test('native example: labels page renders its graph', async ({ page }) => {
  await blockExternalRequests(page)
  const errors = collectErrors(page, [/favicon/, /Failed to load resource/])
  await page.goto('/src/labels/labels.html')

  const canvas = page.locator('#graph canvas')
  await expect(canvas).toHaveCount(1)
  // node fill #91AD49 (GREEN in examples/native/src/labels/index.ts)
  await expectDrawn(page, canvas, hex('#91AD49'), 2000)

  expect(errors).toEqual([])
})
