import { expect, test, type Page } from '@playwright/test'
import {
  circleArea,
  colorStats,
  events,
  expectStats,
  mount,
  openHarness,
  pagePoint,
  toScreen,
  update,
  waitForEvent,
  type TestNode
} from '../harness'
import { hex } from '../helpers'

const RED = hex('#ff0000')
const GREEN = hex('#00c000')
const STROKE = [{ color: '#ff0000', width: 1 }]
const red = (id: string, x: number, y: number, radius = 10): TestNode => ({ id, x, y, radius, style: { color: '#ff0000', stroke: STROKE } })
const green = (id: string, x: number, y: number, radius = 10): TestNode => ({
  id,
  x,
  y,
  radius,
  style: { color: '#00c000', stroke: [{ color: '#00c000', width: 1 }] }
})

const viewOf = async (page: Page) =>
  (await page.evaluate(() => (window as any).harness.graph())).options as { x: number; y: number; zoom: number }

const centroidNear =
  (point: { x: number; y: number }, tolerance = 2) =>
  (s: { centroid: { x: number; y: number } | null }) =>
    s.centroid !== null && Math.abs(s.centroid.x - point.x) <= tolerance && Math.abs(s.centroid.y - point.y) <= tolerance

test.describe('[Renderer] viewport options', () => {
  test('x / y set the graph point drawn at the canvas centre', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { nodes: [red('a', 60, -40)] })
    await expectStats(page, canvas, RED, centroidNear(toScreen({ x: 60, y: -40 })), 'a drawn')

    await update(page, { options: { x: 60, y: -40 } })
    await expectStats(page, canvas, RED, centroidNear({ x: 200, y: 150 }), 'a centred')
    await finish()
  })

  test('zoom scales positions and sizes around the view centre', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { nodes: [red('a', 40, 20)] })
    const at1 = await expectStats(page, canvas, RED, (s) => s.count > 0, 'a drawn')

    await update(page, { options: { zoom: 2 } })
    const at2 = await expectStats(page, canvas, RED, centroidNear(toScreen({ x: 40, y: 20 }, { zoom: 2 })), 'a at zoom 2')
    // radius 10 (+1 stroke) doubles: ~4× the pixels
    expect(at2.count / at1.count).toBeGreaterThan(3.5)
    expect(at2.count / at1.count).toBeLessThan(4.5)

    await update(page, { options: { zoom: 0.5 } })
    await expectStats(page, canvas, RED, centroidNear(toScreen({ x: 40, y: 20 }, { zoom: 0.5 })), 'a at zoom 0.5')
    await finish()
  })

  test('nodes outside the view are not drawn and appear when the view moves to them', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { nodes: [red('near', 0, 0), green('far', 1000, 0)] })
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'near drawn')
    expect((await colorStats(page, canvas, GREEN)).count).toBe(0)

    await update(page, { options: { x: 1000 } })
    await expectStats(page, canvas, GREEN, centroidNear({ x: 200, y: 150 }), 'far drawn once in view')
    expect((await colorStats(page, canvas, RED)).count).toBe(0)
    await finish()
  })

  test('animateViewport interpolates to the new view instead of jumping', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { nodes: [red('a', 0, 0)], options: { animateViewport: 800 } })
    await expectStats(page, canvas, RED, centroidNear({ x: 200, y: 150 }), 'a centred')

    // sample the drawn viewport on every animation frame in the page (a screenshot can be slower than the animation)
    const samples: number[] = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const harness = (window as any).harness
          const xs: number[] = []
          harness.update({ options: { x: -150 } })
          const start = performance.now()
          const frame = () => {
            xs.push(harness.view().x)
            if (performance.now() - start < 1500) requestAnimationFrame(frame)
            else resolve(xs)
          }
          requestAnimationFrame(frame)
        })
    )
    // it passes through intermediate values, monotonically, and ends exactly at the target
    const intermediate = samples.filter((x) => x < -1 && x > -149)
    expect(intermediate.length, 'frames drawn mid-animation').toBeGreaterThan(5)
    expect(
      samples.every((x, i) => i === 0 || x <= samples[i - 1] + 1e-9),
      'monotonic'
    ).toBe(true)
    expect(samples[samples.length - 1]).toBe(-150)
    await expectStats(page, canvas, RED, centroidNear({ x: 350, y: 150 }), 'drawn at the new view')
    await finish()
  })
})

test.describe('[Renderer] wheel zoom', () => {
  const scene = { nodes: [red('a', 0, 0), red('b', 120, 80)], behaviour: { followViewport: true } }

  test('scrolling up zooms in and scrolling down zooms out', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, scene)
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'drawn')

    const center = await pagePoint(canvas, 200, 150)
    await page.mouse.move(center.x, center.y)
    await page.mouse.wheel(0, -100)
    const [zoomIn] = await waitForEvent(page, 'onViewportWheel')
    expect(zoomIn.dz).toBeGreaterThan(0)
    // step = 100 / 500, change = 2^(1.1 × step)
    expect(zoomIn.dz).toBeCloseTo(Math.pow(2, 1.1 * 0.2) - 1, 3)
    await expect.poll(async () => (await viewOf(page)).zoom).toBeGreaterThan(1)

    const zoomed = (await viewOf(page)).zoom
    await page.mouse.wheel(0, 100)
    await expect.poll(async () => (await viewOf(page)).zoom).toBeLessThan(zoomed)
    await finish()
  })

  test('the graph point under the cursor stays under the cursor while zooming', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, scene)
    const b = toScreen({ x: 120, y: 80 })
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'drawn')
    const bRegion = { x: b.x - 40, y: b.y - 40, width: 80, height: 80 }
    const before = await colorStats(page, canvas, RED, { region: bRegion })
    expect(Math.abs(before.centroid!.x - b.x)).toBeLessThanOrEqual(1.5)

    // zoom in with the cursor on node b, off-centre
    const cursor = await pagePoint(canvas, b.x, b.y)
    await page.mouse.move(cursor.x, cursor.y)
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100)
    await expect.poll(async () => (await events(page)).filter((e) => e.name === 'onViewportWheel').length).toBe(3)
    await expect.poll(async () => (await viewOf(page)).zoom).toBeGreaterThan(1.5)

    // b grew but its centre did not move
    const after = await expectStats(page, canvas, RED, (s) => s.count > before.count * 2, 'b zoomed', { region: bRegion })
    expect(Math.abs(after.centroid!.x - b.x), 'b stays under the cursor (x)').toBeLessThanOrEqual(1.5)
    expect(Math.abs(after.centroid!.y - b.y), 'b stays under the cursor (y)').toBeLessThanOrEqual(1.5)
    await finish()
  })

  test('zoom is clamped to maxZoom and no wheel event fires once there', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { ...scene, options: { maxZoom: 1.3 } })
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'drawn')

    const center = await pagePoint(canvas, 200, 150)
    await page.mouse.move(center.x, center.y)
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -200)
    await expect.poll(async () => (await viewOf(page)).zoom).toBeCloseTo(1.3, 5)
    const fired = (await events(page)).filter((e) => e.name === 'onViewportWheel').length

    await page.mouse.wheel(0, -200)
    await page.waitForTimeout(200)
    expect((await events(page)).filter((e) => e.name === 'onViewportWheel')).toHaveLength(fired)
    expect((await viewOf(page)).zoom).toBeCloseTo(1.3, 5)
    await finish()
  })

  test('zoom is clamped to minZoom', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { ...scene, options: { minZoom: 0.8 } })
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'drawn')

    const center = await pagePoint(canvas, 200, 150)
    await page.mouse.move(center.x, center.y)
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 200)
    await expect.poll(async () => (await viewOf(page)).zoom).toBeCloseTo(0.8, 5)
    // at zoom 0.8, node a (r 10 + 1) is drawn at 0.64× the area
    await expectStats(page, canvas, RED, (s) => s.count < circleArea(11) * 2 * 0.75, 'drawn smaller')
    await finish()
  })

  test('without an onViewportWheel handler the page scrolls instead of the graph swallowing the wheel', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await page.evaluate(() => (document.body.style.height = '3000px'))
    await mount(page, { nodes: [red('a', 0, 0)], handlers: [] })
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'drawn')

    const center = await pagePoint(canvas, 200, 150)
    await page.mouse.move(center.x, center.y)
    await page.mouse.wheel(0, 300)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await finish()
  })
})
