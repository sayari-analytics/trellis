import { expect, test, type Page } from '@playwright/test'
import { openHarness } from '../harness'

type Positioned = { id: string; x: number; y: number; radius: number }

/** Runs trellis.layout.Force in the page: a real Worker built from a Blob, exactly as consumers get it. */
const runForce = (page: Page, graph: { nodes: unknown[]; edges: unknown[]; options?: Record<string, unknown> }) =>
  page.evaluate(async (graph) => {
    const layout = (window as any).trellis.layout.Force.Layout()
    try {
      const result = await layout(graph)
      return result as { nodes: Positioned[]; edges: unknown[] }
    } finally {
      layout.delete()
    }
  }, graph)

const distance = (a: Positioned, b: Positioned) => Math.hypot(a.x - b.x, a.y - b.y)

test.describe('[Layout] force (real Web Worker)', () => {
  test('runs in a Worker and returns a finite position for every node', async ({ page }) => {
    const { finish } = await openHarness(page)
    await page.evaluate(() => {
      const Native = window.Worker
      ;(window as any).workersCreated = 0
      window.Worker = class extends Native {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options)
          ;(window as any).workersCreated++
        }
      } as typeof Worker
    })
    const nodes = Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, radius: 10 }))
    const edges = nodes.slice(1).map((n, i) => ({ id: `e${i}`, source: 'n0', target: n.id }))

    const result = await runForce(page, { nodes, edges })

    expect(await page.evaluate(() => (window as any).workersCreated)).toBe(1)
    expect(result.nodes.map((n) => n.id)).toEqual(nodes.map((n) => n.id))
    for (const n of result.nodes) {
      expect(Number.isFinite(n.x) && Number.isFinite(n.y), `node ${n.id} has a finite position`).toBe(true)
    }
    // edges are passed through unchanged
    expect(result.edges).toEqual(edges)
    await finish()
  })

  test('separates nodes (collision radius + padding) and pulls linked nodes together', async ({ page }) => {
    const { finish } = await openHarness(page)
    const nodes = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, radius: 15 }))
    // two linked pairs among otherwise unlinked nodes
    const edges = [
      { id: 'a', source: 'n0', target: 'n1' },
      { id: 'b', source: 'n2', target: 'n3' }
    ]
    const result = await runForce(page, { nodes, edges })
    const byId = Object.fromEntries(result.nodes.map((n) => [n.id, n]))

    for (let i = 0; i < result.nodes.length; i++) {
      for (let j = i + 1; j < result.nodes.length; j++) {
        expect(distance(result.nodes[i], result.nodes[j]), `${result.nodes[i].id}–${result.nodes[j].id}`).toBeGreaterThan(30)
      }
    }
    const linked = (distance(byId.n0, byId.n1) + distance(byId.n2, byId.n3)) / 2
    const unlinked: number[] = []
    for (let i = 4; i < 12; i++) for (let j = i + 1; j < 12; j++) unlinked.push(distance(byId[`n${i}`], byId[`n${j}`]))
    expect(linked).toBeLessThan(unlinked.reduce((a, b) => a + b, 0) / unlinked.length)
    await finish()
  })

  test('fixed nodes (fx / fy) stay where they are pinned', async ({ page }) => {
    const { finish } = await openHarness(page)
    const nodes = [{ id: 'pinned', radius: 10, fx: 123, fy: -45 }, ...Array.from({ length: 6 }, (_, i) => ({ id: `n${i}`, radius: 10 }))]
    const edges = nodes.slice(1).map((n) => ({ id: `e-${n.id}`, source: 'pinned', target: n.id }))
    const result = await runForce(page, { nodes, edges })
    expect(result.nodes.find((n) => n.id === 'pinned')).toMatchObject({ x: 123, y: -45 })
    await finish()
  })

  test('concurrent calls on one layout resolve with their own results', async ({ page }) => {
    const { finish } = await openHarness(page)
    const sizes = await page.evaluate(async () => {
      const layout = (window as any).trellis.layout.Force.Layout()
      const graph = (n: number) => ({ nodes: Array.from({ length: n }, (_, i) => ({ id: `n${i}`, radius: 5 })), edges: [] })
      try {
        const results = await Promise.all([layout(graph(3)), layout(graph(7)), layout(graph(5))])
        return results.map((r: { nodes: unknown[] }) => r.nodes.length)
      } finally {
        layout.delete()
      }
    })
    expect(sizes).toEqual([3, 7, 5])
    await finish()
  })

  test('the force layout output renders on screen', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    const nodes = Array.from({ length: 8 }, (_, i) => ({
      id: `n${i}`,
      radius: 8,
      style: { color: '#ff0000', stroke: [{ color: '#ff0000', width: 1 }] }
    }))
    const edges = nodes.slice(1).map((n) => ({ id: `e-${n.id}`, source: 'n0', target: n.id }))
    await page.evaluate(
      async ({ nodes, edges }) => {
        const layout = (window as any).trellis.layout.Force.Layout()
        const result = await layout({ nodes, edges })
        layout.delete()
        ;(window as any).harness.mount({ nodes: result.nodes, edges, options: { zoom: 0.5 } })
      },
      { nodes, edges }
    )
    await expect.poll(async () => (await canvas.screenshot()).length, { message: 'canvas painted' }).toBeGreaterThan(1000)
    await finish()
  })
})
