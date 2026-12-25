import { expect, test, type Locator, type Page } from '@playwright/test'
import { circleArea, colorStats, expectStats, mount, openHarness, toScreen, update, type ColorStats, type TestNode } from '../harness'
import { hex } from '../helpers'

const RED = hex('#ff0000')
const GREEN = hex('#00c000')
const BLUE = hex('#0000ff')
const BLACK = hex('#000000')

const STROKE = [{ color: '#ff0000', width: 1 }]

const node = (id: string, x: number, y: number, color: string, extra: Partial<TestNode> = {}): TestNode => ({
  id,
  x,
  y,
  radius: 12,
  style: { color },
  ...extra
})

/**
 * Many tests use nodes with a 1px stroke: a node without `style.stroke` is treated as radius 0 (labels overlap it,
 * arrows hide under it, it is culled early). That bug is pinned separately below, see #166.
 */
const stroked = (id: string, x: number, y: number, extra: Partial<TestNode> = {}): TestNode =>
  node(id, x, y, '#ff0000', { style: { color: '#ff0000', stroke: STROKE }, ...extra })

const near = (stats: ColorStats, point: { x: number; y: number }, tolerance = 1.5) =>
  stats.centroid !== null && Math.abs(stats.centroid.x - point.x) <= tolerance && Math.abs(stats.centroid.y - point.y) <= tolerance

test.describe('[Renderer] nodes and edges', () => {
  test('draws each node at its graph position with its radius', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { nodes: [node('a', -80, -40, '#ff0000'), node('b', 90, 50, '#00c000', { radius: 20 })] })

    const red = await expectStats(page, canvas, RED, (s) => s.count > 0, 'node a drawn')
    const green = await colorStats(page, canvas, GREEN)

    expect(near(red, toScreen({ x: -80, y: -40 }))).toBe(true)
    expect(near(green, toScreen({ x: 90, y: 50 }))).toBe(true)
    // filled discs at the requested radius (antialiased rim pixels fall outside the colour tolerance)
    expect(red.count).toBeGreaterThan(circleArea(12) * 0.85)
    expect(red.count).toBeLessThan(circleArea(12) * 1.15)
    expect(green.count).toBeGreaterThan(circleArea(20) * 0.85)
    expect(green.count).toBeLessThan(circleArea(20) * 1.15)
    await finish()
  })

  test('draws an edge between its source and target', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, {
      nodes: [node('a', -100, 0, '#ff0000'), node('b', 100, 0, '#ff0000')],
      edges: [{ id: 'ab', source: 'a', target: 'b', style: { stroke: '#0000ff', width: 4 } }]
    })

    const blue = await expectStats(page, canvas, BLUE, (s) => s.count > 0, 'edge drawn')
    const a = toScreen({ x: -100, y: 0 })
    const b = toScreen({ x: 100, y: 0 })
    // horizontal line from the rim of a to the rim of b, centred on the midpoint
    expect(near(blue, toScreen({ x: 0, y: 0 }), 2)).toBe(true)
    expect(blue.bbox!.minX).toBeLessThanOrEqual(a.x + 12 + 2)
    expect(blue.bbox!.maxX).toBeGreaterThanOrEqual(b.x - 12 - 2)
    expect(blue.bbox!.maxY - blue.bbox!.minY).toBeLessThanOrEqual(6)
    await finish()
  })

  test('edge width controls stroke thickness', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    const edge = (width: number) => [{ id: 'ab', source: 'a', target: 'b', style: { stroke: '#0000ff', width } }]
    await mount(page, { nodes: [node('a', -100, 0, '#ff0000'), node('b', 100, 0, '#ff0000')], edges: edge(2) })
    const thin = await expectStats(page, canvas, BLUE, (s) => s.count > 0, 'thin edge drawn')

    await update(page, { edges: edge(10) })
    const thick = await expectStats(page, canvas, BLUE, (s) => s.count > thin.count * 3, 'thick edge has more pixels')
    expect(thin.bbox!.maxY - thin.bbox!.minY).toBeLessThanOrEqual(3)
    expect(thick.bbox!.maxY - thick.bbox!.minY).toBeGreaterThanOrEqual(8)
    await finish()
  })

  test('node stroke draws a ring outside the fill', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { nodes: [node('a', 0, 0, '#ff0000', { style: { color: '#ff0000', stroke: [{ color: '#0000ff', width: 4 }] } })] })

    const ring = await expectStats(page, canvas, BLUE, (s) => s.count > 0, 'stroke drawn')
    const fill = await colorStats(page, canvas, RED)
    // centred on the node and enclosing the fill
    expect(near(ring, toScreen({ x: 0, y: 0 }))).toBe(true)
    expect(ring.bbox!.minX).toBeLessThan(fill.bbox!.minX)
    expect(ring.bbox!.maxX).toBeGreaterThan(fill.bbox!.maxX)
    // a ring, not a disc: about circumference × width
    expect(ring.count).toBeLessThan(circleArea(12 + 4) - circleArea(12) + 2 * Math.PI * 16)
    await finish()
  })

  test('update() moves, recolours, resizes, adds and removes nodes', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { nodes: [node('a', -50, 0, '#ff0000')] })
    await expectStats(page, canvas, RED, (s) => near(s, toScreen({ x: -50, y: 0 })), 'a at its start position')

    await update(page, { nodes: [node('a', 60, 30, '#ff0000')] })
    await expectStats(page, canvas, RED, (s) => near(s, toScreen({ x: 60, y: 30 })), 'a moved')

    await update(page, { nodes: [node('a', 60, 30, '#ff0000', { radius: 24 })] })
    await expectStats(page, canvas, RED, (s) => s.count > circleArea(24) * 0.85, 'a resized')

    await update(page, { nodes: [node('a', 60, 30, '#00c000', { radius: 24 })] })
    await expectStats(page, canvas, GREEN, (s) => s.count > circleArea(24) * 0.85, 'a recoloured')
    expect((await colorStats(page, canvas, RED)).count).toBe(0)

    await update(page, { nodes: [node('a', 60, 30, '#00c000', { radius: 24 }), node('b', -60, -30, '#ff0000')] })
    await expectStats(page, canvas, RED, (s) => near(s, toScreen({ x: -60, y: -30 })), 'b added')

    await update(page, { nodes: [node('b', -60, -30, '#ff0000')] })
    await expectStats(page, canvas, GREEN, (s) => s.count === 0, 'a removed')
    await finish()
  })

  test('removing an edge or one of its nodes clears the edge', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    const nodes = [node('a', -100, 0, '#ff0000'), node('b', 100, 0, '#ff0000')]
    const edges = [{ id: 'ab', source: 'a', target: 'b', style: { stroke: '#0000ff', width: 4 } }]
    await mount(page, { nodes, edges })
    await expectStats(page, canvas, BLUE, (s) => s.count > 0, 'edge drawn')

    await update(page, { edges: [] })
    await expectStats(page, canvas, BLUE, (s) => s.count === 0, 'edge removed')

    await update(page, { edges })
    await expectStats(page, canvas, BLUE, (s) => s.count > 0, 'edge re-added')
    await update(page, { nodes: [nodes[0]], edges: [] })
    await expectStats(page, canvas, BLUE, (s) => s.count === 0, 'edge gone with its target')
    await finish()
  })

  test('a node partially outside the viewport is still drawn', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    // centre 5px left of the canvas edge, radius 20: a 15px sliver is on screen
    await mount(page, { nodes: [stroked('a', -205, 0, { radius: 20 })] })
    const sliver = await expectStats(page, canvas, RED, (s) => s.count > 100, 'sliver drawn')
    expect(sliver.bbox!.minX).toBe(0)
    expect(sliver.bbox!.maxX).toBeLessThanOrEqual(16)
    await finish()
  })

  test('a stroke-less node partially outside the viewport is still drawn (#166)', async ({ page }) => {
    test.fail(true, 'https://github.com/sayari-analytics/trellis/issues/166: culled as soon as its centre leaves the viewport')
    const { canvas } = await openHarness(page)
    await mount(page, { nodes: [node('a', -205, 0, '#ff0000', { radius: 20 })] })
    await expectStats(page, canvas, RED, (s) => s.count > 100, 'sliver drawn')
  })
})

test.describe('[Renderer] arrows', () => {
  const arrowEdge = (arrow: string) => [{ id: 'ab', source: 'a', target: 'b', style: { stroke: '#0000ff', width: 2, arrow } }]

  /**
   * The arrowhead (ArrowTexture: 12 long × 6 wide graph units) is mostly antialiased edge at zoom 1, so arrow tests
   * render at zoom 3: nodes at x=±50 land at canvas x=50 / 350, the 2px line becomes a 6px band (rows 147-152) and the
   * head ±9px around it.
   */
  const ZOOMED = { zoom: 3 }

  /** Arrowhead ink: blue pixels clear of the line band, in the left and right halves of the canvas. */
  const arrowInk = async (page: Page, canvas: Locator) => {
    const half = async (x: number) => {
      const above = await colorStats(page, canvas, BLUE, { region: { x, y: 0, width: 200, height: 145 } })
      const below = await colorStats(page, canvas, BLUE, { region: { x, y: 155, width: 200, height: 145 } })
      return { count: above.count + below.count, bbox: above.bbox }
    }
    const left = await half(0)
    const right = await half(200)
    return { left: left.count, right: right.count, head: right.bbox }
  }

  test('no arrow draws no arrowhead', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { nodes: [stroked('a', -50, 0), stroked('b', 50, 0)], edges: arrowEdge('none'), options: ZOOMED })
    await expectStats(page, canvas, BLUE, (s) => s.count > 0, 'edge drawn')
    const ink = await arrowInk(page, canvas)
    expect([ink.left, ink.right]).toEqual([0, 0])
    await finish()
  })

  test('a forward arrow is drawn at the target rim only', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { nodes: [stroked('a', -50, 0), stroked('b', 50, 0)], edges: arrowEdge('forward'), options: ZOOMED })
    await expect.poll(async () => (await arrowInk(page, canvas)).right, { message: 'arrowhead at target' }).toBeGreaterThan(5)

    const ink = await arrowInk(page, canvas)
    expect(ink.left).toBe(0)
    // the tip touches b's outer rim (b centre x=350, outer radius (12 + 1) × 3 = 39 → x=311) and the head is 12 × 3 = 36
    // long, so its wide base (the only part clear of the line band) starts at x≈275 and stays short of the rim
    const rim = 350 - 39
    expect(ink.head!.minX).toBeGreaterThanOrEqual(rim - 36 - 3)
    expect(ink.head!.minX).toBeLessThanOrEqual(rim - 36 + 6)
    expect(ink.head!.maxX).toBeLessThan(rim)
    await finish()
  })

  test('reverse and both arrows are drawn at the matching ends', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { nodes: [stroked('a', -50, 0), stroked('b', 50, 0)], edges: arrowEdge('reverse'), options: ZOOMED })
    await expect.poll(async () => (await arrowInk(page, canvas)).left, { message: 'arrowhead at source' }).toBeGreaterThan(5)
    expect((await arrowInk(page, canvas)).right).toBe(0)

    await mount(page, { nodes: [stroked('a', -50, 0), stroked('b', 50, 0)], edges: arrowEdge('both'), options: ZOOMED })
    await expect
      .poll(
        async () => {
          const ink = await arrowInk(page, canvas)
          return ink.left > 5 && ink.right > 5
        },
        { message: 'arrowheads at both ends' }
      )
      .toBe(true)
    await finish()
  })

  test('changing the arrow style via update() draws the arrow at the target (#167)', async ({ page }) => {
    test.fail(true, 'https://github.com/sayari-analytics/trellis/issues/167: an arrow added by update() is left unpositioned at the origin')
    const { canvas } = await openHarness(page)
    await mount(page, { nodes: [stroked('a', -50, 0), stroked('b', 50, 0)], edges: arrowEdge('none'), options: ZOOMED })
    await expectStats(page, canvas, BLUE, (s) => s.count > 0, 'edge drawn')

    await update(page, { edges: arrowEdge('forward') })
    await expect
      .poll(async () => (await arrowInk(page, canvas)).right, { message: 'arrowhead at target', timeout: 3_000 })
      .toBeGreaterThan(5)
  })

  test('arrows are visible between nodes without a stroke (#166)', async ({ page }) => {
    test.fail(
      true,
      'https://github.com/sayari-analytics/trellis/issues/166: stroke-less nodes have radius 0, so the head hides under the node'
    )
    const { canvas } = await openHarness(page)
    await mount(page, { nodes: [node('a', -50, 0, '#ff0000'), node('b', 50, 0, '#ff0000')], edges: arrowEdge('forward'), options: ZOOMED })
    await expectStats(page, canvas, BLUE, (s) => s.count > 0, 'edge drawn')
    await expect
      .poll(async () => (await arrowInk(page, canvas)).right, { message: 'arrowhead at target', timeout: 3_000 })
      .toBeGreaterThan(5)
  })
})

test.describe('[Renderer] labels', () => {
  const labelled = (radius: number, stroke?: typeof STROKE): TestNode =>
    node('a', 0, -40, '#ff0000', {
      radius,
      label: 'Hello trellis',
      style: { color: '#ff0000', stroke, label: { color: '#000000', fontSize: 14 } }
    })
  const center = toScreen({ x: 0, y: -40 })

  test('a label is drawn centred just below its node at any radius', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    for (const radius of [12, 30]) {
      await mount(page, { nodes: [labelled(radius, STROKE)] })
      const text = await expectStats(page, canvas, BLACK, (s) => s.count > 30, `label drawn (r=${radius})`, { tolerance: 60 })
      expect(text.bbox!.minY, `label clears the node (r=${radius})`).toBeGreaterThan(center.y + radius)
      expect(text.bbox!.minY, `label sits just under the node (r=${radius})`).toBeLessThan(center.y + radius + 12)
      expect(Math.abs(text.centroid!.x - center.x)).toBeLessThan(6)
    }
    await finish()
  })

  test('adding and removing a label via update()', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { nodes: [stroked('a', 0, -40)] })
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'node drawn')
    expect((await colorStats(page, canvas, BLACK, { tolerance: 60 })).count).toBe(0)

    await update(page, { nodes: [labelled(12, STROKE)] })
    await expectStats(page, canvas, BLACK, (s) => s.count > 30, 'label drawn', { tolerance: 60 })

    await update(page, { nodes: [stroked('a', 0, -40)] })
    await expectStats(page, canvas, BLACK, (s) => s.count === 0, 'label removed', { tolerance: 60 })
    await finish()
  })

  test('a label on a node without a stroke clears the node (#166)', async ({ page }) => {
    test.fail(
      true,
      'https://github.com/sayari-analytics/trellis/issues/166: stroke-less nodes have radius 0, so the label overlaps the node'
    )
    const { canvas } = await openHarness(page)
    await mount(page, { nodes: [labelled(30)] })
    const text = await expectStats(page, canvas, BLACK, (s) => s.count > 30, 'label drawn', { tolerance: 60 })
    expect(text.bbox!.minY).toBeGreaterThan(center.y + 30)
  })

  test('an edge label is drawn at the edge midpoint', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, {
      nodes: [stroked('a', -100, 0), stroked('b', 100, 0)],
      edges: [
        {
          id: 'ab',
          source: 'a',
          target: 'b',
          label: 'EDGE',
          style: { stroke: '#0000ff', width: 2, label: { color: '#000000', fontSize: 14 } }
        }
      ]
    })
    const text = await expectStats(page, canvas, BLACK, (s) => s.count > 20, 'edge label drawn', { tolerance: 60 })
    expect(Math.abs(text.centroid!.x - 200)).toBeLessThan(4)
    expect(Math.abs(text.centroid!.y - 150)).toBeLessThan(16)
    await finish()
  })
})
