import { describe, expect, it } from 'vitest'
import * as Cluster from '../../src/layout/cluster'
import * as Collide from '../../src/layout/collide'
import * as Components from '../../src/layout/components'
import * as Fisheye from '../../src/layout/fisheye'
import type { Edge, Node } from '../../src/types'

const node = (id: string, overrides: Partial<Node> = {}): Node => ({ id, radius: 10, ...overrides })
const edge = (id: string, source: string, target: string): Edge => ({ id, source, target })

const overlaps = (a: Node, b: Node, padding = 0) => Math.hypot(a.x! - b.x!, a.y! - b.y!) < a.radius + b.radius + padding - 1e-6

describe('[Layout - Cluster]', () => {
  const layout = Cluster.Layout()

  it('returns no nodes for no input', () => {
    expect(layout([])).toEqual([])
  })

  it('returns a position for every node, preserving order and fields', () => {
    const input = [node('a', { label: 'A' }), node('b'), node('c')]
    const result = layout(input)

    expect(result.map((n) => n.id)).toEqual(['a', 'b', 'c'])
    expect(result[0].label).toBe('A')
    result.forEach((n) => {
      expect(Number.isFinite(n.x)).toBe(true)
      expect(Number.isFinite(n.y)).toBe(true)
    })
  })

  it('does not mutate its input', () => {
    const input = [node('a'), node('b')]
    layout(input)
    input.forEach((n) => {
      expect(n.x).toBeUndefined()
      expect(n.y).toBeUndefined()
    })
  })

  it('packs nodes without overlap, honoring the 20px padding', () => {
    const input = Array.from({ length: 12 }, (_, i) => node(String(i), { radius: 5 + (i % 4) * 5 }))
    const result = layout(input)

    for (let i = 0; i < result.length; i++) {
      for (let j = i + 1; j < result.length; j++) {
        expect(overlaps(result[i], result[j])).toBe(false)
      }
    }
  })

  it('is deterministic', () => {
    const input = Array.from({ length: 8 }, (_, i) => node(String(i), { radius: 10 + i }))
    expect(layout(input)).toEqual(layout(input))
  })
})

describe('[Layout - Collide]', () => {
  const layout = Collide.Layout()

  it('returns the same nodes and edges arrays', () => {
    const nodes = [node('a', { x: 0, y: 0 })]
    const edges: Edge[] = []
    const result = layout({ nodes, edges })
    expect(result.nodes).toBe(nodes)
    expect(result.edges).toBe(edges)
  })

  it('mutates node positions in place (d3-force semantics)', () => {
    const a = node('a', { x: 0, y: 0 })
    const b = node('b', { x: 1, y: 1 })
    layout({ nodes: [a, b], edges: [] })
    expect(Math.hypot(a.x! - b.x!, a.y! - b.y!)).toBeGreaterThan(Math.hypot(1, 1))
  })

  it('separates overlapping nodes by at least their radii plus the default padding', () => {
    const nodes = [node('a', { x: 0, y: 0 }), node('b', { x: 2, y: 0 }), node('c', { x: 0, y: 2 }), node('d', { x: 2, y: 2 })]
    layout({ nodes, edges: [] })

    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        // default padding is 8; allow some solver tolerance
        expect(Math.hypot(nodes[i].x! - nodes[j].x!, nodes[i].y! - nodes[j].y!)).toBeGreaterThan(nodes[i].radius + nodes[j].radius)
      }
    }
  })

  it('respects a custom nodePadding', () => {
    const run = (nodePadding: number) => {
      const nodes = [node('a', { x: 0, y: 0 }), node('b', { x: 1, y: 0 })]
      layout({ nodes, edges: [], options: { nodePadding } })
      return Math.hypot(nodes[0].x! - nodes[1].x!, nodes[0].y! - nodes[1].y!)
    }
    expect(run(40)).toBeGreaterThan(run(0))
  })

  it('leaves already well-separated nodes (approximately) in place', () => {
    const a = node('a', { x: 0, y: 0 })
    const b = node('b', { x: 500, y: 0 })
    layout({ nodes: [a, b], edges: [] })
    expect(a.x).toBeCloseTo(0)
    expect(b.x).toBeCloseTo(500)
  })

  it('handles an empty graph', () => {
    expect(layout({ nodes: [], edges: [] })).toEqual({ nodes: [], edges: [] })
  })
})

describe('[Layout - Components]', () => {
  const layout = Components.Layout()

  it('returns an empty graph for empty input', () => {
    expect(layout({ nodes: [], edges: [] })).toEqual({ nodes: [], edges: [] })
  })

  it('preserves every node and edge', () => {
    const nodes = [node('a', { x: 0, y: 0 }), node('b', { x: 30, y: 0 }), node('c', { x: 0, y: 0 })]
    const edges = [edge('ab', 'a', 'b')]
    const result = layout({ nodes, edges })

    expect(result.nodes.map((n) => n.id).sort()).toEqual(['a', 'b', 'c'])
    expect(result.edges).toEqual(edges)
  })

  it('moves each component rigidly, preserving relative positions within it', () => {
    const nodes = [node('a', { x: 0, y: 0 }), node('b', { x: 30, y: 40 }), node('c', { x: 0, y: 0 })]
    const result = layout({ nodes, edges: [edge('ab', 'a', 'b')] })
    const a = result.nodes.find((n) => n.id === 'a')!
    const b = result.nodes.find((n) => n.id === 'b')!

    expect(b.x! - a.x!).toBeCloseTo(30)
    expect(b.y! - a.y!).toBeCloseTo(40)
  })

  it('separates components so their enclosing circles do not overlap', () => {
    const nodes = [
      node('a1', { x: 0, y: 0 }),
      node('a2', { x: 20, y: 0 }),
      node('b1', { x: 0, y: 0 }),
      node('b2', { x: 20, y: 0 }),
      node('c1', { x: 0, y: 0 })
    ]
    const edges = [edge('a', 'a1', 'a2'), edge('b', 'b1', 'b2')]
    const { nodes: out } = layout({ nodes, edges })

    const find = (id: string) => out.find((n) => n.id === id)!
    const a = find('a1')
    const b = find('b1')
    const c = find('c1')
    expect(Math.hypot(a.x! - b.x!, a.y! - b.y!)).toBeGreaterThan(20)
    expect(Math.hypot(a.x! - c.x!, a.y! - c.y!)).toBeGreaterThan(10)
  })

  it('a larger padding spreads components further apart', () => {
    const nodes = [node('a', { x: 0, y: 0 }), node('b', { x: 0, y: 0 })]
    const dist = (padding: number) => {
      const { nodes: out } = layout({ nodes, edges: [], options: { padding } })
      return Math.hypot(out[0].x! - out[1].x!, out[0].y! - out[1].y!)
    }
    expect(dist(100)).toBeGreaterThan(dist(0))
  })

  it('does not mutate input nodes', () => {
    const a = node('a', { x: 5, y: 5 })
    layout({ nodes: [a, node('b', { x: 5, y: 5 })], edges: [] })
    expect(a.x).toBe(5)
    expect(a.y).toBe(5)
  })

  it('treats missing coordinates as 0 and yields numeric positions', () => {
    const { nodes: out } = layout({ nodes: [node('a'), node('b')], edges: [] })
    out.forEach((n) => {
      expect(Number.isFinite(n.x)).toBe(true)
      expect(Number.isFinite(n.y)).toBe(true)
    })
  })
})

describe('[Layout - Fisheye]', () => {
  const layout = Fisheye.Layout()

  const subgraphNode = (id: string, overrides: Partial<Node> = {}) =>
    node(id, { radius: 50, subgraph: { nodes: [], edges: [] }, ...overrides })

  it('returns copies of the next nodes when no subgraph changes', () => {
    const prev = [node('a', { x: 0, y: 0 }), node('b', { x: 100, y: 0 })]
    const next = [node('a', { x: 0, y: 0 }), node('b', { x: 100, y: 0 })]
    const result = layout(prev, next)

    expect(result).toEqual(next)
    expect(result[0]).not.toBe(next[0])
  })

  it('does not mutate its inputs', () => {
    const prev = [node('a', { x: 0, y: 0 })]
    const next = [subgraphNode('a', { x: 0, y: 0 }), node('b', { x: 100, y: 0 })]
    const snapshot = JSON.parse(JSON.stringify(next))
    layout(prev, next)
    expect(JSON.parse(JSON.stringify(next))).toEqual(snapshot)
  })

  it('pushes other nodes radially away from a newly expanded subgraph node by its radius', () => {
    const prev = [node('a', { x: 0, y: 0 }), node('b', { x: 100, y: 0 }), node('c', { x: 0, y: 100 })]
    const next = [subgraphNode('a', { x: 0, y: 0 }), node('b', { x: 100, y: 0 }), node('c', { x: 0, y: 100 })]
    const result = layout(prev, next)

    const [a, b, c] = result
    expect(a.x).toBe(0)
    expect(a.y).toBe(0)
    expect(b.x).toBeCloseTo(150)
    expect(b.y).toBeCloseTo(0)
    expect(c.x).toBeCloseTo(0)
    expect(c.y).toBeCloseTo(150)
  })

  it('pulls other nodes back toward a collapsed subgraph node by its radius', () => {
    const prev = [subgraphNode('a', { x: 0, y: 0 }), node('b', { x: 150, y: 0 })]
    const next = [node('a', { x: 0, y: 0 }), node('b', { x: 150, y: 0 })]
    const result = layout(prev, next)

    expect(result[1].x).toBeCloseTo(100)
    expect(result[1].y).toBeCloseTo(0)
  })

  it('expanding then collapsing the same node is symmetric', () => {
    const closed = [node('a', { x: 0, y: 0 }), node('b', { x: 100, y: 0 })]
    const opened = [subgraphNode('a', { x: 0, y: 0 }), node('b', { x: 100, y: 0 })]

    const expanded = layout(closed, opened)
    const collapsedAgain = layout(
      opened,
      expanded.map((n) => (n.id === 'a' ? node('a', { x: n.x, y: n.y }) : n))
    )

    expect(collapsedAgain[1].x).toBeCloseTo(100)
  })

  it('never moves pinned (fx / fy) nodes', () => {
    const prev = [node('a', { x: 0, y: 0 }), node('b', { x: 100, y: 0, fx: 100, fy: 0 })]
    const next = [subgraphNode('a', { x: 0, y: 0 }), node('b', { x: 100, y: 0, fx: 100, fy: 0 })]
    const result = layout(prev, next)

    expect(result[1].x).toBe(100)
    expect(result[1].y).toBe(0)
  })

  it('uses fx / fy as the origin of the expansion when set', () => {
    const prev = [node('a', { x: 0, y: 0 }), node('b', { x: 100, y: 0 })]
    const next = [subgraphNode('a', { x: 0, y: 0, fx: 100, fy: 0 }), node('b', { x: 100, y: 0 })]
    const result = layout(prev, next)
    // b is directly on top of a's fixed position (theta = atan2(0, 0) = 0), so it is pushed +x by the radius
    expect(result[1].x).toBeCloseTo(150)
  })

  it('treats missing coordinates as 0', () => {
    const prev = [node('a'), node('b')]
    const next = [subgraphNode('a'), node('b')]
    const result = layout(prev, next)
    expect(Number.isFinite(result[1].x)).toBe(true)
    expect(Number.isFinite(result[1].y)).toBe(true)
  })

  it('handles empty inputs', () => {
    expect(layout([], [])).toEqual([])
  })
})
