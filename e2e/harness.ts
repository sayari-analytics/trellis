import { expect, type Locator, type Page } from '@playwright/test'
import { collectErrors, type RGB } from './helpers'

/** Mirrors the trellis Node / Edge / Options shapes the specs use (kept loose: it crosses page.evaluate as JSON). */
export type TestNode = { id: string; x?: number; y?: number; radius: number; label?: string; style?: Record<string, unknown> }
export type TestEdge = { id: string; source: string; target: string; label?: string; style?: Record<string, unknown> }
export type MountOptions = {
  width?: number
  height?: number
  nodes?: TestNode[]
  edges?: TestEdge[]
  options?: Record<string, unknown>
  /** opt into what a typical app does with gesture events (see e2e/fixtures/harness.html) */
  behaviour?: { followNodeDrag?: boolean; followViewport?: boolean }
  /** wire only these renderer callbacks (default: all of them), e.g. to model an app that only handles drag */
  handlers?: string[]
}
export type RecordedEvent = {
  name: string
  type: string
  target?: string
  x?: number
  y?: number
  dx?: number
  dy?: number
  dz?: number
  shiftKey?: boolean
}
export type ColorStats = {
  count: number
  centroid: { x: number; y: number } | null
  bbox: { minX: number; minY: number; maxX: number; maxY: number } | null
}

export const WIDTH = 400
export const HEIGHT = 300

/** Opens the harness page and fails the test on any page error / console.error (asserted in `finish`). */
export const openHarness = async (page: Page) => {
  const errors = collectErrors(page)
  await page.goto('/e2e/fixtures/harness.html')
  await page.waitForFunction(() => 'harness' in window && 'trellis' in window)
  return {
    canvas: page.locator('#graph canvas'),
    errors,
    finish: () => expect(errors, 'page errors / console.error').toEqual([])
  }
}

export const mount = (page: Page, options: MountOptions) => page.evaluate((options) => (window as any).harness.mount(options), options)

export const update = (page: Page, patch: Partial<Pick<MountOptions, 'nodes' | 'edges' | 'options'>>) =>
  page.evaluate((patch) => (window as any).harness.update(patch), patch)

export const events = (page: Page): Promise<RecordedEvent[]> => page.evaluate(() => (window as any).events)

export const clearEvents = (page: Page) => page.evaluate(() => ((window as any).events = []))

export const eventNames = async (page: Page) => (await events(page)).map((event) => event.name)

/** Polls the event log until an event with `name` (and optionally `target`) has been recorded, and returns it. */
export const waitForEvent = async (page: Page, name: string, target?: string) => {
  await expect
    .poll(async () => (await events(page)).some((e) => e.name === name && (target === undefined || e.target === target)), {
      message: `expected a ${name}${target ? ` on ${target}` : ''} event`
    })
    .toBe(true)
  return (await events(page)).filter((e) => e.name === name && (target === undefined || e.target === target))
}

/**
 * Pixel statistics for every pixel within `tolerance` of `color`, from a real screenshot of `locator` (WebGL canvases
 * have no preserved drawing buffer, so toDataURL would be blank). Coordinates are CSS pixels relative to the element;
 * `region` (element-relative) restricts the sample.
 */
export type Region = { x: number; y: number; width: number; height: number }
export type StatsOptions = { tolerance?: number; region?: Region }

export const colorStats = async (page: Page, locator: Locator, color: RGB, options: StatsOptions = {}): Promise<ColorStats> => {
  const { tolerance = 40, region } = options
  const box = await locator.boundingBox()
  if (!box) throw new Error('element is not visible')
  const clip = region
    ? { x: box.x + region.x, y: box.y + region.y, width: region.width, height: region.height }
    : { x: box.x, y: box.y, width: box.width, height: box.height }
  const png = (await page.screenshot({ clip })).toString('base64')
  const offset = { x: region?.x ?? 0, y: region?.y ?? 0 }
  return page.evaluate(
    async ({ png, color, tolerance, offset }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${png}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const { data, width } = context.getImageData(0, 0, canvas.width, canvas.height)
      let count = 0
      let sumX = 0
      let sumY = 0
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (let i = 0; i < data.length; i += 4) {
        if (
          Math.abs(data[i] - color[0]) <= tolerance &&
          Math.abs(data[i + 1] - color[1]) <= tolerance &&
          Math.abs(data[i + 2] - color[2]) <= tolerance
        ) {
          const x = ((i / 4) % width) + offset.x
          const y = Math.floor(i / 4 / width) + offset.y
          count++
          sumX += x
          sumY += y
          minX = Math.min(minX, x)
          minY = Math.min(minY, y)
          maxX = Math.max(maxX, x)
          maxY = Math.max(maxY, y)
        }
      }
      return count === 0
        ? { count, centroid: null, bbox: null }
        : { count, centroid: { x: sumX / count, y: sumY / count }, bbox: { minX, minY, maxX, maxY } }
    },
    { png, color, tolerance, offset }
  )
}

/** Polls until `predicate` holds for the color stats (rendering happens on the next animation frame or later). */
export const expectStats = async (
  page: Page,
  locator: Locator,
  color: RGB,
  predicate: (stats: ColorStats) => boolean,
  message: string,
  options: StatsOptions = {}
) => {
  await expect.poll(async () => predicate(await colorStats(page, locator, color, options)), { message, timeout: 10_000 }).toBe(true)
  return colorStats(page, locator, color, options)
}

/**
 * Graph → canvas CSS pixels. Measured against the real renderer: options.x/y is the graph point drawn at the canvas
 * centre and distances scale by zoom (resolution 2 + autoDensity keep CSS pixels 1:1 with graph units at zoom 1).
 */
export const toScreen = (
  point: { x: number; y: number },
  view: { x?: number; y?: number; zoom?: number } = {},
  size: { width: number; height: number } = { width: WIDTH, height: HEIGHT }
) => {
  const zoom = view.zoom ?? 1
  return {
    x: size.width / 2 + (point.x - (view.x ?? 0)) * zoom,
    y: size.height / 2 + (point.y - (view.y ?? 0)) * zoom
  }
}

/** Pixel count of a filled circle, for "this node is drawn at full size" assertions. */
export const circleArea = (radius: number) => Math.PI * radius * radius

/** Page coordinates of a canvas-relative point, for page.mouse. */
export const pagePoint = async (locator: Locator, x: number, y: number) => {
  const box = await locator.boundingBox()
  if (!box) throw new Error('canvas is not visible')
  return { x: box.x + x, y: box.y + y }
}
