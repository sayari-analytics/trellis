import { expect, test, type Page } from '@playwright/test'
import { expectStats, pagePoint, toScreen } from '../harness'
import { collectErrors, hex } from '../helpers'

const RED = hex('#ff0000')

type ControlEvent = { name: string; x?: number; y?: number; radius?: number; dx?: number; dy?: number }

const open = async (page: Page) => {
  const errors = collectErrors(page)
  await page.goto('/e2e/fixtures/bindings.html')
  await page.waitForFunction(() => 'view' in window)
  const canvas = page.locator('#graph canvas')
  await expectStats(page, canvas, RED, (s) => s.count > 0, 'graph drawn')
  return { canvas, finish: () => expect(errors, 'page errors / console.error').toEqual([]) }
}
const controlEvents = (page: Page): Promise<ControlEvent[]> => page.evaluate(() => (window as any).events)
const view = (page: Page): Promise<{ x: number; y: number; zoom: number }> => page.evaluate(() => (window as any).view())

test.describe('[Bindings] native controls', () => {
  test('controls render as accessible buttons at their configured positions', async ({ page }) => {
    const { finish } = await open(page)
    const zoomIn = page.getByRole('button', { name: 'Zoom in' })
    const zoomOut = page.getByRole('button', { name: 'Zoom out' })
    const select = page.getByRole('button', { name: 'Select' })
    const download = page.getByRole('button', { name: 'Download' })
    for (const button of [zoomIn, zoomOut, select, download]) await expect(button).toBeVisible()

    await expect(page.locator('.zoom-container')).toHaveCSS('top', '10px')
    await expect(page.locator('.selection-container')).toHaveCSS('top', '80px')
    await expect(page.locator('.download-container')).toHaveCSS('top', '120px')
    // stacked controls don't overlap each other
    const boxes = await Promise.all([zoomOut, select, download].map((b) => b.boundingBox()))
    expect(boxes[0]!.y + boxes[0]!.height).toBeLessThanOrEqual(boxes[1]!.y)
    expect(boxes[1]!.y + boxes[1]!.height).toBeLessThanOrEqual(boxes[2]!.y)
    await finish()
  })

  test('zoom buttons change the zoom, clamped to the min/max', async ({ page }) => {
    const { canvas, finish } = await open(page)
    const zoomIn = page.getByRole('button', { name: 'Zoom in' })
    const zoomOut = page.getByRole('button', { name: 'Zoom out' })

    await zoomIn.click()
    await expect.poll(async () => (await view(page)).zoom).toBeCloseTo(1 / 0.6, 5)
    // the nodes are redrawn bigger
    await expectStats(page, canvas, RED, (s) => s.bbox !== null && s.bbox.maxX - s.bbox.minX > 2 * 60 * (1 / 0.6), 'zoomed in')

    for (let i = 0; i < 4; i++) await zoomIn.click()
    await expect.poll(async () => (await view(page)).zoom).toBe(2.5)

    for (let i = 0; i < 8; i++) await zoomOut.click()
    await expect.poll(async () => (await view(page)).zoom).toBe(0.5)
    const names = (await controlEvents(page)).map((e) => e.name)
    expect(names.filter((n) => n === 'zoomIn')).toHaveLength(5)
    expect(names.filter((n) => n === 'zoomOut')).toHaveLength(8)
    await finish()
  })

  test('without selection mode, dragging the viewport pans', async ({ page }) => {
    const { canvas, finish } = await open(page)
    const from = await pagePoint(canvas, 200, 60)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 40, from.y, { steps: 8 })
    await page.mouse.up()

    await expect.poll(async () => (await view(page)).x).toBeCloseTo(-40, -1)
    expect((await controlEvents(page)).some((e) => e.name === 'selection')).toBe(false)
    await finish()
  })

  test('selection mode turns a viewport drag into a circular selection from the drag origin', async ({ page }) => {
    const { canvas, finish } = await open(page)
    await page.getByRole('button', { name: 'Select' }).click()

    const origin = toScreen({ x: 0, y: -60 })
    const from = await pagePoint(canvas, origin.x, origin.y)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 30, from.y + 40, { steps: 10 })

    await expect.poll(async () => (await controlEvents(page)).filter((e) => e.name === 'selection').length).toBeGreaterThan(0)
    const selections = (await controlEvents(page)).filter((e) => e.name === 'selection')
    const last = selections[selections.length - 1]
    // centred on the drag origin in graph coordinates, radius = distance dragged (3-4-5 triangle → 50)
    expect(last.x).toBeCloseTo(0, 0)
    expect(last.y).toBeCloseTo(-60, 0)
    expect(last.radius).toBeCloseTo(50, -1)
    // the view did not pan while selecting
    expect((await controlEvents(page)).some((e) => e.name === 'viewportDrag')).toBe(false)
    expect(await view(page)).toMatchObject({ x: 0, y: 0 })

    // releasing ends selection mode: the next drag pans again
    await page.mouse.up()
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 40, from.y, { steps: 8 })
    await page.mouse.up()
    await expect.poll(async () => (await view(page)).x).toBeLessThan(-20)
    await finish()
  })

  test('the download button saves the URL returned by onClick under the configured file name', async ({ page }) => {
    const { finish } = await open(page)
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download' }).click()])

    expect(download.suggestedFilename()).toBe('graph.txt')
    const path = await download.path()
    const { readFile } = await import('node:fs/promises')
    expect(await readFile(path, 'utf8')).toBe('trellis export')
    expect((await controlEvents(page)).map((e) => e.name)).toEqual(['download'])
    await finish()
  })
})
