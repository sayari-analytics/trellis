import { expect, test } from '@playwright/test'
import {
  clearEvents,
  colorStats,
  eventNames,
  events,
  expectStats,
  mount,
  openHarness,
  pagePoint,
  toScreen,
  waitForEvent,
  type TestNode
} from '../harness'
import { hex } from '../helpers'

const RED = hex('#ff0000')
const STROKE = [{ color: '#ff0000', width: 1 }]
const node = (id: string, x: number, y: number, radius = 20): TestNode => ({
  id,
  x,
  y,
  radius,
  style: { color: '#ff0000', stroke: STROKE }
})

/** Two nodes joined by a thick horizontal edge, with empty viewport above and below. */
const scene = {
  nodes: [node('a', -100, 0), node('b', 100, 0)],
  edges: [{ id: 'ab', source: 'a', target: 'b', style: { stroke: '#0000ff', width: 8 } }]
}
const A = toScreen({ x: -100, y: 0 })
const EDGE_MIDPOINT = toScreen({ x: 0, y: 0 })
const EMPTY = toScreen({ x: 0, y: -100 })

test.describe('[Renderer] node pointer events', () => {
  test('hovering a node emits pointer enter, leaving emits pointer leave, with graph coordinates', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, scene)
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'scene drawn')

    const empty = await pagePoint(canvas, EMPTY.x, EMPTY.y)
    const onA = await pagePoint(canvas, A.x + 5, A.y - 5)
    await page.mouse.move(empty.x, empty.y)
    await page.mouse.move(onA.x, onA.y, { steps: 5 })
    const [enter] = await waitForEvent(page, 'onNodePointerEnter', 'a')
    // event coordinates are graph coordinates of the pointer
    expect(enter.x).toBeCloseTo(-95, 0)
    expect(enter.y).toBeCloseTo(-5, 0)

    await page.mouse.move(empty.x, empty.y, { steps: 5 })
    await waitForEvent(page, 'onNodePointerLeave', 'a')
    await finish()
  })

  test('the hit area is the node disc: just outside the radius is not a hit', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, scene)
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'scene drawn')

    // 30px above a's centre, radius 20 (+1 stroke): outside
    const outside = await pagePoint(canvas, A.x, A.y - 30)
    await page.mouse.click(outside.x, outside.y)
    await waitForEvent(page, 'onViewportClick')
    expect(await eventNames(page)).not.toContain('onNodeClick')

    await clearEvents(page)
    const inside = await pagePoint(canvas, A.x, A.y - 15)
    await page.mouse.click(inside.x, inside.y)
    await waitForEvent(page, 'onNodeClick', 'a')
    await finish()
  })

  test('a click emits pointer down, pointer up and click on the node, not on the viewport', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, scene)
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'scene drawn')

    const onA = await pagePoint(canvas, A.x, A.y)
    await page.mouse.click(onA.x, onA.y)
    await waitForEvent(page, 'onNodeClick', 'a')

    const names = await eventNames(page)
    expect(names).toContain('onNodePointerDown')
    expect(names).toContain('onNodePointerUp')
    expect(names.indexOf('onNodePointerDown')).toBeLessThan(names.indexOf('onNodeClick'))
    // node handlers stop propagation: the viewport does not also see a click
    expect(names).not.toContain('onViewportClick')
    expect(names).not.toContain('onNodeDoubleClick')
    await finish()
  })

  test('a double click emits one double-click event', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, scene)
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'scene drawn')

    const onA = await pagePoint(canvas, A.x, A.y)
    await page.mouse.dblclick(onA.x, onA.y)
    await waitForEvent(page, 'onNodeDoubleClick', 'a')
    expect((await eventNames(page)).filter((name) => name === 'onNodeDoubleClick')).toHaveLength(1)
    await finish()
  })

  test('two clicks further apart than the double-click window are two single clicks', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, scene)
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'scene drawn')

    const onA = await pagePoint(canvas, A.x, A.y)
    await page.mouse.click(onA.x, onA.y)
    await waitForEvent(page, 'onNodeClick', 'a')
    // the renderer's double-click window is 500ms (setTimeout in NodeRenderer.pointerDown)
    await page.waitForTimeout(650)
    await page.mouse.click(onA.x, onA.y)
    await expect.poll(async () => (await eventNames(page)).filter((name) => name === 'onNodeClick').length).toBe(2)
    expect(await eventNames(page)).not.toContain('onNodeDoubleClick')
    await finish()
  })

  test('dragging a node emits drag start, drag deltas and drag end, and the app can move it', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { ...scene, behaviour: { followNodeDrag: true } })
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'scene drawn')

    const from = await pagePoint(canvas, A.x, A.y)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 40, from.y + 60, { steps: 8 })
    await page.mouse.up()

    await waitForEvent(page, 'onNodeDragEnd', 'a')
    const log = await events(page)
    const names = log.map((event) => event.name)
    expect(names.indexOf('onNodeDragStart')).toBeLessThan(names.indexOf('onNodeDrag'))
    expect(names.lastIndexOf('onNodeDrag')).toBeLessThan(names.indexOf('onNodeDragEnd'))
    // deltas sum to the pointer movement in graph units (zoom 1)
    const drags = log.filter((event) => event.name === 'onNodeDrag')
    expect(drags.reduce((sum, event) => sum + event.dx!, 0)).toBeCloseTo(40, 0)
    expect(drags.reduce((sum, event) => sum + event.dy!, 0)).toBeCloseTo(60, 0)
    // a drag is not a click, and the viewport did not pan
    expect(names).not.toContain('onNodeClick')
    expect(names).not.toContain('onViewportDrag')

    // the app applied the deltas, so node a is now drawn 40px right / 60px down
    const graph = await page.evaluate(() => (window as any).harness.graph())
    expect(graph.nodes.find((n: TestNode) => n.id === 'a')).toMatchObject({ x: -60, y: 60 })
    const moved = toScreen({ x: -60, y: 60 })
    await expectStats(
      page,
      canvas,
      RED,
      (s) => s.bbox !== null && s.bbox.minX <= moved.x - 19 && s.bbox.maxY >= moved.y + 19,
      'node a redrawn at its new position'
    )
    await finish()
  })

  test('an app that only handles onNodeDrag can click and drag nodes without errors', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    // every other callback (pointer up/down, drag start/end, click) is left undefined
    await mount(page, { ...scene, handlers: ['onNodeDrag'], behaviour: { followNodeDrag: true } })
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'scene drawn')

    const onA = await pagePoint(canvas, A.x, A.y)
    await page.mouse.click(onA.x, onA.y)
    await page.mouse.move(onA.x, onA.y)
    await page.mouse.down()
    await page.mouse.move(onA.x + 30, onA.y, { steps: 6 })
    await page.mouse.up()

    await expect.poll(async () => (await eventNames(page)).filter((name) => name === 'onNodeDrag').length).toBeGreaterThan(0)
    expect(new Set(await eventNames(page))).toEqual(new Set(['onNodeDrag']))
    await finish()
  })
})

test.describe('[Renderer] edge pointer events', () => {
  test('hovering and clicking an edge emits edge events with the edge as target', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, scene)
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'scene drawn')

    const empty = await pagePoint(canvas, EMPTY.x, EMPTY.y)
    const onEdge = await pagePoint(canvas, EDGE_MIDPOINT.x, EDGE_MIDPOINT.y)
    await page.mouse.move(empty.x, empty.y)
    await page.mouse.move(onEdge.x, onEdge.y, { steps: 5 })
    await waitForEvent(page, 'onEdgePointerEnter', 'ab')

    await page.mouse.down()
    await page.mouse.up()
    await waitForEvent(page, 'onEdgeClick', 'ab')
    expect(await eventNames(page)).not.toContain('onViewportClick')

    await page.mouse.move(empty.x, empty.y, { steps: 5 })
    await waitForEvent(page, 'onEdgePointerLeave', 'ab')
    await finish()
  })

  test('a point beside the edge (outside its width) is the viewport, not the edge', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, scene)
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'scene drawn')

    // width 8 → hit band ±4; 15px above the line is clearly outside
    const beside = await pagePoint(canvas, EDGE_MIDPOINT.x, EDGE_MIDPOINT.y - 15)
    await page.mouse.click(beside.x, beside.y)
    await waitForEvent(page, 'onViewportClick')
    expect(await eventNames(page)).not.toContain('onEdgeClick')
    await finish()
  })
})

test.describe('[Renderer] viewport pointer events', () => {
  test('a click on empty space emits viewport pointer down, up and click', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, scene)
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'scene drawn')

    const empty = await pagePoint(canvas, EMPTY.x, EMPTY.y)
    await page.mouse.click(empty.x, empty.y)
    const [click] = await waitForEvent(page, 'onViewportClick')
    expect(await eventNames(page)).toEqual(expect.arrayContaining(['onViewportPointerDown', 'onViewportPointerUp']))
    expect(click.x).toBeCloseTo(0, 0)
    expect(click.y).toBeCloseTo(-100, 0)
    await finish()
  })

  test('dragging empty space pans the view when the app applies the deltas', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { ...scene, behaviour: { followViewport: true } })
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'scene drawn')
    const before = await colorStats(page, canvas, RED)

    const from = await pagePoint(canvas, EMPTY.x, EMPTY.y)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 50, from.y + 30, { steps: 10 })
    await page.mouse.up()

    await waitForEvent(page, 'onViewportDragEnd')
    const names = await eventNames(page)
    expect(names.indexOf('onViewportDragStart')).toBeLessThan(names.indexOf('onViewportDrag'))
    // the content follows the pointer: everything shifts by (+50, +30) on screen
    const after = await expectStats(page, canvas, RED, (s) => s.centroid !== null && s.centroid.x > before.centroid!.x + 40, 'view panned')
    expect(after.centroid!.x - before.centroid!.x).toBeCloseTo(50, -1)
    expect(after.centroid!.y - before.centroid!.y).toBeCloseTo(30, -1)
    expect(names).not.toContain('onViewportClick')
    await finish()
  })

  test('pointer movement under the 5px drag threshold is a click, not a drag', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, scene)
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'scene drawn')

    const from = await pagePoint(canvas, EMPTY.x, EMPTY.y)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 3, from.y + 2, { steps: 3 })
    await page.mouse.up()
    await waitForEvent(page, 'onViewportClick')
    expect(await eventNames(page)).not.toContain('onViewportDrag')
    await finish()
  })
})
