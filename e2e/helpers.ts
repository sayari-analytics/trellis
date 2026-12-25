import { expect, type Locator, type Page } from '@playwright/test'

export type RGB = [number, number, number]

export const hex = (color: string): RGB => {
  const n = parseInt(color.replace('#', ''), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Keeps the run hermetic: anything not served by the local dev servers (e.g. Google Fonts) is aborted. */
export const blockExternalRequests = (page: Page) =>
  page.route(
    (url) => url.hostname !== 'localhost' && url.protocol !== 'data:' && url.protocol !== 'blob:',
    (route) => route.abort()
  )

/**
 * Fails the test on any uncaught page error or console.error. Call before navigating.
 * `ignore` lists console messages that are known noise (e.g. a missing favicon).
 */
export const collectErrors = (page: Page, ignore: RegExp[] = []) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error' && !ignore.some((pattern) => pattern.test(message.text()))) {
      errors.push(`console.error: ${message.text()}`)
    }
  })
  return errors
}

/**
 * Counts the pixels of `locator`'s on-screen rendering that are within `tolerance` (per channel) of `color`.
 *
 * WebGL canvases are created without preserveDrawingBuffer, so reading them back with toDataURL/readPixels returns
 * a blank buffer. Instead, take a real screenshot of the element and decode it in a 2D canvas.
 */
export const countPixels = async (page: Page, locator: Locator, color: RGB, tolerance = 40) => {
  const png = (await locator.screenshot()).toString('base64')
  return page.evaluate(
    async ({ png, color, tolerance }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${png}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
      let count = 0
      for (let i = 0; i < data.length; i += 4) {
        if (
          Math.abs(data[i] - color[0]) <= tolerance &&
          Math.abs(data[i + 1] - color[1]) <= tolerance &&
          Math.abs(data[i + 2] - color[2]) <= tolerance
        ) {
          count++
        }
      }
      return count
    },
    { png, color, tolerance }
  )
}

/** Waits until at least `min` pixels of `color` are drawn (rendering is async: fonts, textures, animation frames). */
export const expectDrawn = async (page: Page, locator: Locator, color: RGB, min: number) => {
  await expect
    .poll(() => countPixels(page, locator, color), {
      message: `expected at least ${min} pixels near rgb(${color.join(', ')})`,
      timeout: 15_000
    })
    .toBeGreaterThanOrEqual(min)
}
