import { expect, type Locator, type Page } from '@playwright/test'

export type RGB = [number, number, number]

export const hex = (color: string): RGB => {
  const n = parseInt(color.replace('#', ''), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1'])
const isLocal = (url: URL) => LOCAL_HOSTS.has(url.hostname) || url.protocol === 'data:' || url.protocol === 'blob:'

/** Keeps the run hermetic: anything not served by the local test servers (e.g. Google Fonts) is aborted. */
export const blockExternalRequests = (page: Page) =>
  page.route(
    (url) => !isLocal(url),
    (route) => route.abort()
  )

/**
 * Collects every uncaught page error and console.error; assert the result is empty. Call before navigating.
 *
 * Only two things are tolerated: requests aborted by blockExternalRequests (net::ERR_FAILED) and a missing
 * /favicon.ico. A failed local resource (texture, icon, font, module) is still reported. Resource-error text does
 * not include the URL, so the favicon is matched on the message's source location.
 */
export const collectErrors = (page: Page) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    const text = message.text()
    const url = message.location().url
    const blockedExternal = text.includes('net::ERR_FAILED') && url !== '' && !isLocal(new URL(url))
    const missingFavicon = url.endsWith('/favicon.ico')
    if (!blockedExternal && !missingFavicon) errors.push(`console.error: ${text}${url ? ` (${url})` : ''}`)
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
export const expectDrawn = async (page: Page, locator: Locator, color: RGB, min: number, timeout = 15_000) => {
  await expect
    .poll(() => countPixels(page, locator, color), {
      message: `expected at least ${min} pixels near rgb(${color.join(', ')})`,
      timeout
    })
    .toBeGreaterThanOrEqual(min)
}
