import { describe, expect, it } from 'vitest'
import {
  angle,
  bfs,
  boundsToDimensions,
  boundsToViewport,
  clamp,
  connectedComponents,
  distance,
  equals,
  getSelectionBounds,
  mergeBounds,
  viewportToBounds
} from '../../src/utils/api'
import type { Annotation, Edge, Node } from '../../src/types'

const node = (id: string, overrides: Partial<Node> = {}): Node => ({ id, radius: 10, ...overrides })
const edge = (id: string, source: string, target: string): Edge => ({ id, source, target })

describe('[Utils - api]', () => {
  describe('clamp', () => {
    it('returns the value when within range', () => {
      expect(clamp(0, 10, 5)).toBe(5)
    })

    it('clamps below min and above max', () => {
      expect(clamp(0, 10, -5)).toBe(0)
      expect(clamp(0, 10, 15)).toBe(10)
    })

    it('is inclusive of the bounds', () => {
      expect(clamp(0, 10, 0)).toBe(0)
      expect(clamp(0, 10, 10)).toBe(10)
    })

    it('handles negative ranges', () => {
      expect(clamp(-10, -5, -7)).toBe(-7)
      expect(clamp(-10, -5, 0)).toBe(-5)
    })
  })

  describe('distance', () => {
    it('computes euclidean distance', () => {
      expect(distance(0, 0, 3, 4)).toBe(5)
    })

    it('is symmetric and zero for identical points', () => {
      expect(distance(1, 2, 4, 6)).toBe(distance(4, 6, 1, 2))
      expect(distance(7, 7, 7, 7)).toBe(0)
    })
  })

  describe('angle', () => {
    // angle(x0, y0, x1, y1) is the direction from (x1, y1) back toward (x0, y0)
    it('returns a value in [0, 2π)', () => {
      const points: [number, number][] = [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
        [1, 1],
        [-1, -1],
        [-1, 1],
        [1, -1]
      ]
      for (const [x, y] of points) {
        const a = angle(0, 0, x, y)
        expect(a).toBeGreaterThanOrEqual(0)
        expect(a).toBeLessThan(Math.PI * 2)
      }
    })

    it('computes the angle for axis-aligned vectors', () => {
      expect(angle(1, 0, 0, 0)).toBeCloseTo(0)
      expect(angle(0, 1, 0, 0)).toBeCloseTo(Math.PI / 2)
      expect(angle(-1, 0, 0, 0)).toBeCloseTo(Math.PI)
      expect(angle(0, -1, 0, 0)).toBeCloseTo((3 * Math.PI) / 2)
    })

    it('normalizes negative atan2 results into the positive range', () => {
      // atan2(-1, -1) = -3π/4 => 5π/4
      expect(angle(-1, -1, 0, 0)).toBeCloseTo((5 * Math.PI) / 4)
    })
  })

  describe('equals', () => {
    it('is reference/primitive equality for identical values', () => {
      expect(equals(1, 1)).toBe(true)
      expect(equals('a', 'a')).toBe(true)
      expect(equals(1, 2)).toBe(false)
      const obj = {}
      expect(equals(obj, obj)).toBe(true)
    })

    it('compares arrays deeply and by length', () => {
      expect(equals([1, 2, 3], [1, 2, 3])).toBe(true)
      expect(equals([1, 2, 3], [1, 2])).toBe(false)
      expect(equals([1, 2, 3], [1, 2, 4])).toBe(false)
      expect(equals([[1], [2]], [[1], [2]])).toBe(true)
    })

    it('compares objects deeply', () => {
      expect(equals({ a: 1, b: { c: [1, 2] } }, { a: 1, b: { c: [1, 2] } })).toBe(true)
      expect(equals({ a: 1 }, { a: 2 })).toBe(false)
      expect(equals({ a: 1 }, { a: 1, b: 2 })).toBe(false)
      expect(equals({ a: { b: 1 } }, { a: { b: 2 } })).toBe(false)
    })

    // KNOWN BUG: equals([], {}) is true because both are typeof 'object' with zero keys.
    // it.fails passes while the bug exists and will start failing (prompting removal) once fixed.
    it.fails('treats an array and a non-array object as different', () => {
      expect(equals([] as unknown, {} as unknown)).toBe(false)
    })

    it('handles null and mismatched primitive types', () => {
      expect(equals(null, null)).toBe(true)
      expect(equals(1 as unknown, '1' as unknown)).toBe(false)
      expect(equals(undefined, null as unknown)).toBe(false)
    })
  })

  describe('bounds', () => {
    describe('getSelectionBounds', () => {
      it('returns a zero-size box at the origin for no elements', () => {
        expect(getSelectionBounds([])).toEqual({ left: 0, top: 0, right: 0, bottom: 0 })
      })

      it('applies padding on every side', () => {
        expect(getSelectionBounds([], 5)).toEqual({ left: -5, top: -5, right: 5, bottom: 5 })
      })

      it('encloses a single node using its radius', () => {
        expect(getSelectionBounds([node('a', { x: 100, y: 50, radius: 10 })])).toEqual({
          left: 0, // extents start at the origin
          top: 0,
          right: 110,
          bottom: 60
        })
      })

      it('encloses multiple nodes', () => {
        const bounds = getSelectionBounds([node('a', { x: -100, y: -50, radius: 10 }), node('b', { x: 100, y: 50, radius: 20 })])
        expect(bounds).toEqual({ left: -110, top: -60, right: 120, bottom: 70 })
      })

      it('treats missing coordinates as 0', () => {
        expect(getSelectionBounds([node('a', { radius: 10 })])).toEqual({ left: -10, top: -10, right: 10, bottom: 10 })
      })

      it('encloses circle annotations via radius', () => {
        const annotation: Annotation = { type: 'circle', id: 'c', x: 0, y: 0, radius: 25, style: { color: '#000' } }
        expect(getSelectionBounds([annotation])).toEqual({ left: -25, top: -25, right: 25, bottom: 25 })
      })

      it('encloses rectangle annotations via width/height', () => {
        const annotation: Annotation = { type: 'rectangle', id: 'r', x: 0, y: 0, width: 30, height: 40, style: { color: '#000' } }
        expect(getSelectionBounds([annotation])).toEqual({ left: 0, top: 0, right: 30, bottom: 40 })
      })

      it('encloses text annotations via width/height when x is 0', () => {
        const annotation: Annotation = {
          type: 'text',
          id: 't',
          x: 0,
          y: 0,
          width: 10,
          height: 15,
          content: 'hi',
          style: { color: '#000' }
        }
        expect(getSelectionBounds([annotation])).toEqual({ left: 0, top: 0, right: 10, bottom: 15 })
      })

      // KNOWN BUG: the width/height branch computes `bottom` from `el.x + el.height` instead of `el.y + el.height`.
      // These it.fails cases assert the correct behavior and will flip to failing once the source is fixed.
      it.fails('computes rectangle bottom from y + height', () => {
        const annotation: Annotation = { type: 'rectangle', id: 'r', x: 100, y: 10, width: 5, height: 20, style: { color: '#000' } }
        expect(getSelectionBounds([annotation]).bottom).toBe(30)
      })

      it.fails('computes text annotation bottom from y + height', () => {
        const annotation: Annotation = {
          type: 'text',
          id: 't',
          x: -20,
          y: 0,
          width: 10,
          height: 15,
          content: 'hi',
          style: { color: '#000' }
        }
        expect(getSelectionBounds([annotation]).bottom).toBe(15)
      })
    })

    describe('mergeBounds', () => {
      const a = { left: 0, top: 0, right: 10, bottom: 10 }
      const b = { left: -5, top: 2, right: 8, bottom: 20 }

      it('returns the union', () => {
        expect(mergeBounds(a, b)).toEqual({ left: -5, top: 0, right: 10, bottom: 20 })
      })

      it('is commutative', () => {
        expect(mergeBounds(a, b)).toEqual(mergeBounds(b, a))
      })

      it('applies padding outward', () => {
        expect(mergeBounds(a, b, 2)).toEqual({ left: -7, top: -2, right: 12, bottom: 22 })
      })
    })

    describe('viewportToBounds / boundsToViewport / boundsToDimensions', () => {
      const dimensions = { width: 200, height: 100 }

      it('converts an origin viewport at zoom 1 into centered bounds', () => {
        expect(viewportToBounds({ x: 0, y: 0, zoom: 1 }, dimensions)).toEqual({ left: -100, top: -50, right: 100, bottom: 50 })
      })

      it('shrinks the visible bounds as zoom increases', () => {
        expect(viewportToBounds({ x: 0, y: 0, zoom: 2 }, dimensions)).toEqual({ left: -50, top: -25, right: 50, bottom: 25 })
      })

      it('moves the bounds opposite to the viewport translation', () => {
        const bounds = viewportToBounds({ x: 10, y: 20, zoom: 1 }, dimensions)
        expect(bounds).toEqual({ left: -110, top: -70, right: 90, bottom: 30 })
      })

      it('fits to width when the target is wider than the viewport aspect ratio', () => {
        const viewport = boundsToViewport({ left: -200, top: -50, right: 200, bottom: 50 }, dimensions)
        expect(viewport.zoom).toBeCloseTo(200 / 400)
      })

      it('fits to height when the target is taller than the viewport aspect ratio', () => {
        const viewport = boundsToViewport({ left: -50, top: -100, right: 50, bottom: 100 }, dimensions)
        expect(viewport.zoom).toBeCloseTo(100 / 200)
      })

      it('round trips for bounds centered on the origin', () => {
        const viewport = { x: 0, y: 0, zoom: 1.5 }
        const bounds = viewportToBounds(viewport, dimensions)
        const result = boundsToViewport(bounds, dimensions)
        expect(result.zoom).toBeCloseTo(viewport.zoom)
        expect(result.x).toBeCloseTo(viewport.x)
        expect(result.y).toBeCloseTo(viewport.y)
      })

      it('boundsToDimensions divides the extent by zoom', () => {
        expect(boundsToDimensions({ left: 0, top: 0, right: 100, bottom: 50 }, 2)).toEqual({ width: 50, height: 25 })
        expect(boundsToDimensions({ left: -10, top: -10, right: 10, bottom: 10 }, 1)).toEqual({ width: 20, height: 20 })
      })
    })
  })

  describe('connectedComponents', () => {
    it('returns no components for an empty graph', () => {
      expect(connectedComponents({ nodes: [], edges: [] })).toEqual([])
    })

    it('returns one component per isolated node', () => {
      const result = connectedComponents({ nodes: [node('a'), node('b'), node('c')], edges: [] })
      expect(result).toHaveLength(3)
      result.forEach((component) => {
        expect(component.nodes).toHaveLength(1)
        expect(component.edges).toHaveLength(0)
      })
    })

    it('groups connected nodes and their edges', () => {
      const result = connectedComponents({
        nodes: [node('a'), node('b'), node('c'), node('d'), node('e')],
        edges: [edge('ab', 'a', 'b'), edge('bc', 'b', 'c'), edge('de', 'd', 'e')]
      })

      expect(result).toHaveLength(2)
      const [first, second] = result
      expect(first.nodes.map((n) => n.id).sort()).toEqual(['a', 'b', 'c'])
      expect(first.edges.map((e) => e.id).sort()).toEqual(['ab', 'bc'])
      expect(second.nodes.map((n) => n.id).sort()).toEqual(['d', 'e'])
      expect(second.edges.map((e) => e.id)).toEqual(['de'])
    })

    it('treats edges as undirected', () => {
      const result = connectedComponents({
        nodes: [node('a'), node('b'), node('c')],
        edges: [edge('ba', 'b', 'a'), edge('bc', 'b', 'c')]
      })
      expect(result).toHaveLength(1)
      expect(result[0].nodes).toHaveLength(3)
    })

    it('keeps parallel edges between the same pair', () => {
      const result = connectedComponents({
        nodes: [node('a'), node('b')],
        edges: [edge('e1', 'a', 'b'), edge('e2', 'a', 'b'), edge('e3', 'b', 'a')]
      })
      expect(result).toHaveLength(1)
      expect(result[0].edges.map((e) => e.id).sort()).toEqual(['e1', 'e2', 'e3'])
    })

    it('handles self-loops without duplicating nodes', () => {
      const result = connectedComponents({ nodes: [node('a')], edges: [edge('aa', 'a', 'a')] })
      expect(result).toHaveLength(1)
      expect(result[0].nodes).toHaveLength(1)
      expect(result[0].edges.map((e) => e.id)).toEqual(['aa'])
    })

    it('preserves node object identity', () => {
      const a = node('a')
      const result = connectedComponents({ nodes: [a], edges: [] })
      expect(result[0].nodes[0]).toBe(a)
    })

    // KNOWN BUG: only the outer adjacency map uses Object.create(null); the inner `{}` collides with
    // Object.prototype keys, so a target id of "constructor" throws `push is not a function`.
    it.fails('handles node ids that collide with Object.prototype keys', () => {
      const result = connectedComponents({
        nodes: [node('constructor'), node('toString')],
        edges: [edge('e', 'constructor', 'toString')]
      })
      expect(result).toHaveLength(1)
      expect(result[0].nodes).toHaveLength(2)
    })
  })

  describe('bfs', () => {
    const graph = {
      nodes: [node('a'), node('b'), node('c'), node('d'), node('e')],
      edges: [edge('ab', 'a', 'b'), edge('ac', 'a', 'c'), edge('bd', 'b', 'd'), edge('ce', 'c', 'e')]
    }

    it('yields nodes breadth-first from the first node', () => {
      const ids = [...bfs(() => true, graph)].map((n) => n.id)
      expect(ids).toEqual(['a', 'b', 'c', 'd', 'e'])
    })

    it('only yields nodes matching the predicate, but still traverses through non-matching ones', () => {
      const ids = [...bfs((n) => n.id === 'd' || n.id === 'e', graph)].map((n) => n.id)
      expect(ids).toEqual(['d', 'e'])
    })

    it('yields nothing when no node matches', () => {
      expect([...bfs(() => false, graph)]).toEqual([])
    })

    it("does not reach nodes outside the first node's component", () => {
      const ids = [...bfs(() => true, { nodes: [node('a'), node('b'), node('x')], edges: [edge('ab', 'a', 'b')] })].map((n) => n.id)
      expect(ids).toEqual(['a', 'b'])
    })

    it('terminates on cycles', () => {
      const ids = [
        ...bfs(() => true, {
          nodes: [node('a'), node('b'), node('c')],
          edges: [edge('ab', 'a', 'b'), edge('bc', 'b', 'c'), edge('ca', 'c', 'a')]
        })
      ].map((n) => n.id)
      expect(ids.sort()).toEqual(['a', 'b', 'c'])
    })

    it('throws on an empty graph (no first node)', () => {
      expect(() => [...bfs(() => true, { nodes: [], edges: [] })]).toThrow()
    })
  })
})
