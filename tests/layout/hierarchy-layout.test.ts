import { describe, expect, it } from 'vitest'
import * as Hierarchy from '../../src/layout/hierarchy'
import * as Radial from '../../src/layout/radial'
import type { Edge, Node } from '../../src/types'

const node = (id: string, overrides: Partial<Node> = {}): Node => ({ id, radius: 10, ...overrides })
const edge = (id: string, source: string, target: string): Edge => ({ id, source, target })

//        a
//      / | \
//     b  c  d
//     |
//     e
const nodes = ['a', 'b', 'c', 'd', 'e'].map((id) => node(id))
const edges = [edge('ab', 'a', 'b'), edge('ac', 'a', 'c'), edge('ad', 'a', 'd'), edge('be', 'b', 'e')]

const position = (result: { nodes: Node[] }, id: string) => {
  const found = result.nodes.find((n) => n.id === id)!
  return { x: found.x!, y: found.y! }
}

describe('[Layout - Hierarchy]', () => {
  const layout = Hierarchy.Layout()

  it('returns the graph untouched when the root is unknown', () => {
    const result = layout('missing', { nodes, edges })
    expect(result.nodes).toBe(nodes)
    expect(result.edges).toBe(edges)
  })

  it('does not mutate the input nodes', () => {
    const input = nodes.map((n) => ({ ...n }))
    layout('a', { nodes: input, edges })
    input.forEach((n) => {
      expect(n.x).toBeUndefined()
      expect(n.y).toBeUndefined()
    })
  })

  it('returns the same edges array', () => {
    expect(layout('a', { nodes, edges }).edges).toBe(edges)
  })

  it('positions every reachable node and preserves node order and other fields', () => {
    const result = layout('a', { nodes, edges })
    expect(result.nodes.map((n) => n.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
    result.nodes.forEach((n) => {
      expect(Number.isFinite(n.x)).toBe(true)
      expect(Number.isFinite(n.y)).toBe(true)
      expect(n.radius).toBe(10)
    })
  })

  it('leaves nodes unreachable from the root unchanged', () => {
    const island = node('island')
    const result = layout('a', { nodes: [...nodes, island], edges })
    expect(result.nodes[result.nodes.length - 1]).toBe(island)
  })

  it('lays out the root on top with depth increasing downward by the node size', () => {
    const result = layout('a', { nodes, edges })
    const a = position(result, 'a')
    const b = position(result, 'b')
    const e = position(result, 'e')

    expect(b.y).toBeGreaterThan(a.y)
    expect(e.y).toBeGreaterThan(b.y)
    expect(position(result, 'c').y).toBe(b.y)
    expect(position(result, 'd').y).toBe(b.y)
  })

  it('uses nodeSize to control sibling and level spacing', () => {
    const narrow = layout('a', { nodes, edges, options: { nodeSize: [50, 100] } })
    const wide = layout('a', { nodes, edges, options: { nodeSize: [100, 200] } })

    const gap = (r: { nodes: Node[] }, a: string, b: string) => Math.abs(position(r, a).x - position(r, b).x)
    const rise = (r: { nodes: Node[] }, a: string, b: string) => Math.abs(position(r, a).y - position(r, b).y)

    expect(gap(wide, 'b', 'c')).toBeCloseTo(gap(narrow, 'b', 'c') * 2)
    expect(rise(wide, 'a', 'b')).toBeCloseTo(rise(narrow, 'a', 'b') * 2)
  })

  it('centers the parent over its children', () => {
    const result = layout('a', { nodes, edges })
    const childXs = ['b', 'c', 'd'].map((id) => position(result, id).x)
    const a = position(result, 'a')
    expect(a.x).toBeGreaterThanOrEqual(Math.min(...childXs))
    expect(a.x).toBeLessThanOrEqual(Math.max(...childXs))
  })

  it('translates the layout by options.x / options.y', () => {
    const base = layout('a', { nodes, edges })
    const shifted = layout('a', { nodes, edges, options: { x: 100, y: 50 } })

    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      expect(position(shifted, id).x).toBeCloseTo(position(base, id).x + 100)
      expect(position(shifted, id).y).toBeCloseTo(position(base, id).y - 50)
    }
  })

  it("moves the layout with the root node's existing position", () => {
    // note: unlike options.y (which is inverted), the root's own y shifts the tree in the same direction
    const base = layout('a', { nodes, edges })
    const positionedRoot = nodes.map((n) => (n.id === 'a' ? { ...n, x: 40, y: 20 } : n))
    const result = layout('a', { nodes: positionedRoot, edges })

    expect(position(result, 'b').x).toBeCloseTo(position(base, 'b').x + 40)
    expect(position(result, 'b').y).toBeCloseTo(position(base, 'b').y + 20)
  })

  describe('anchor', () => {
    const base = layout('a', { nodes, edges })

    it('top (default) matches the base layout', () => {
      const top = layout('a', { nodes, edges, options: { anchor: 'top' } })
      expect(top.nodes).toEqual(base.nodes)
    })

    it('left swaps x and y so the tree grows horizontally to the right', () => {
      const left = layout('a', { nodes, edges, options: { anchor: 'left' } })
      for (const id of ['a', 'b', 'c', 'd', 'e']) {
        expect(position(left, id).x).toBeCloseTo(position(base, id).y)
        expect(position(left, id).y).toBeCloseTo(position(base, id).x)
      }
    })

    it('bottom flips the tree vertically so the root is lowest', () => {
      const bottom = layout('a', { nodes, edges, options: { anchor: 'bottom' } })
      expect(position(bottom, 'a').y).toBeGreaterThan(position(bottom, 'b').y)
      expect(position(bottom, 'b').y).toBeGreaterThan(position(bottom, 'e').y)
      for (const id of ['a', 'b', 'c', 'd', 'e']) {
        expect(position(bottom, id).x).toBeCloseTo(position(base, id).x)
      }
    })

    it('right grows the tree horizontally to the left', () => {
      const right = layout('a', { nodes, edges, options: { anchor: 'right' } })
      expect(position(right, 'a').x).toBeGreaterThan(position(right, 'b').x)
      expect(position(right, 'b').x).toBeGreaterThan(position(right, 'e').x)
    })
  })

  describe('traversal and ordering', () => {
    it('sort orders siblings', () => {
      const byIdDescending = (a: { data: { node: Node } }, b: { data: { node: Node } }) => b.data.node.id.localeCompare(a.data.node.id)
      const ascending = layout('a', { nodes, edges })
      const descending = layout('a', { nodes, edges, options: { sort: byIdDescending as never } })

      expect(position(ascending, 'b').x).toBeLessThan(position(ascending, 'd').x)
      expect(position(descending, 'b').x).toBeGreaterThan(position(descending, 'd').x)
    })

    it('accepts an array of sort functions applied in order', () => {
      const compare = (a: { data: { node: Node } }, b: { data: { node: Node } }) => b.data.node.id.localeCompare(a.data.node.id)
      const result = layout('a', { nodes, edges, options: { sort: [compare as never] } })
      expect(position(result, 'b').x).toBeGreaterThan(position(result, 'd').x)
    })

    it('bfs=false produces a deeper tree when the graph has a cycle', () => {
      const cyclic = [...edges, edge('ed', 'e', 'd')]
      const bfs = layout('a', { nodes, edges: cyclic, options: { bfs: true } })
      const dfs = layout('a', { nodes, edges: cyclic, options: { bfs: false } })

      const maxY = (r: { nodes: Node[] }) => Math.max(...r.nodes.map((n) => n.y!))
      expect(maxY(dfs)).toBeGreaterThan(maxY(bfs))
    })
  })

  describe('size / separation / alignment', () => {
    it('size fits the tree into the given extent', () => {
      const result = layout('a', { nodes, edges, options: { size: [300, 100] } })
      const xs = result.nodes.map((n) => n.x!)
      const ys = result.nodes.map((n) => n.y!)
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(100)
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(300 + 1e-6)
    })

    it('a custom separation changes sibling spacing', () => {
      const tight = layout('a', { nodes, edges, options: { separation: () => 1 } })
      const loose = layout('a', { nodes, edges, options: { separation: () => 3 } })
      const gap = (r: { nodes: Node[] }) => Math.abs(position(r, 'b').x - position(r, 'c').x)
      expect(gap(loose)).toBeCloseTo(gap(tight) * 3)
    })

    it('alignment is accepted and yields finite positions', () => {
      for (const alignment of ['min', 'mid', 'max'] as const) {
        const result = layout('a', { nodes, edges, options: { alignment } })
        result.nodes.forEach((n) => {
          expect(Number.isFinite(n.x)).toBe(true)
          expect(Number.isFinite(n.y)).toBe(true)
        })
      }
    })
  })
})

describe('[Layout - Radial]', () => {
  const layout = Radial.Layout()

  it('returns the same edges when the root is unknown', () => {
    expect(layout('missing', { nodes, edges }).edges).toBe(edges)
  })

  // KNOWN BUG: with an unknown root the underlying Hierarchy layout returns nodes unpositioned, and Radial then
  // maps x/y through cos(undefined ?? 0) * 0, collapsing every node onto the origin (Hierarchy leaves them untouched).
  it.fails('leaves existing node positions untouched when the root is unknown', () => {
    const positioned = nodes.map((n, i) => ({ ...n, x: i * 10, y: i * 20 }))
    const result = layout('missing', { nodes: positioned, edges })
    expect(result.nodes.map((n) => [n.x, n.y])).toEqual(positioned.map((n) => [n.x, n.y]))
  })

  it('places the root at the center', () => {
    const result = layout('a', { nodes, edges })
    const a = position(result, 'a')
    expect(a.x).toBeCloseTo(0)
    expect(a.y).toBeCloseTo(0)
  })

  it('places each depth level on a concentric ring from the center', () => {
    const result = layout('a', { nodes, edges, options: { radius: 300 } })
    const r = (id: string) => Math.hypot(position(result, id).x, position(result, id).y)

    expect(r('b')).toBeCloseTo(r('c'))
    expect(r('c')).toBeCloseTo(r('d'))
    expect(r('e')).toBeGreaterThan(r('b'))
    // the deepest level sits at the requested radius
    expect(r('e')).toBeCloseTo(300)
  })

  it('defaults the outer radius to 600', () => {
    const result = layout('a', { nodes, edges })
    expect(Math.hypot(position(result, 'e').x, position(result, 'e').y)).toBeCloseTo(600)
  })

  it('offsets the center by options.x / options.y (y is inverted)', () => {
    const result = layout('a', { nodes, edges, options: { x: 100, y: 40 } })
    const a = position(result, 'a')
    expect(a.x).toBeCloseTo(100)
    expect(a.y).toBeCloseTo(-40)
  })

  it('supports bfs=false', () => {
    const result = layout('a', { nodes, edges, options: { bfs: false } })
    result.nodes.forEach((n) => {
      expect(Number.isFinite(n.x)).toBe(true)
      expect(Number.isFinite(n.y)).toBe(true)
    })
  })
})
