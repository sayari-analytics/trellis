import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The force layout ships its simulation as a string (d3-force UMD bundle + serialized worker function) inside a Blob.
 * Here the Blob source is captured and executed against a fake worker `self`, so the real d3-force simulation runs
 * end-to-end without needing a Worker implementation.
 */
type Position = { id: string; radius: number; x: number; y: number }

describe('[Layout - Force worker script]', () => {
  let self: { onmessage?: (event: { data: unknown }) => void; postMessage: ReturnType<typeof vi.fn> }
  let source: string

  const run = (data: { nodes: unknown[]; edges: unknown[]; options?: unknown; v?: number }) => {
    self.onmessage!({ data: { v: 0, ...data } })
    const [message] = self.postMessage.mock.calls[self.postMessage.mock.calls.length - 1]
    return message as { v: number; nodes: Position[] }
  }

  const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)

  beforeEach(async () => {
    const OriginalBlob = globalThis.Blob
    vi.stubGlobal(
      'Blob',
      class CapturingBlob extends OriginalBlob {
        constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
          super(parts, options)
          source = String(parts?.[0])
        }
      }
    )
    vi.stubGlobal('Worker', class {})
    // Spy on the static methods instead of replacing the URL global: vitest itself uses URL at runtime (vitest >= 4)
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:x')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    vi.resetModules()
    await import('../../src/layout/force')

    self = { postMessage: vi.fn() }
    vi.stubGlobal('self', self)
    // `source` is this repo's own first-party worker script, captured from the Blob constructor above (no external
    // input): a plain script that reads `d3` / `self` from the global scope, exactly as it would inside a Worker
    new Function(source).call(globalThis)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    Reflect.deleteProperty(globalThis, 'd3')
  })

  it('registers a message handler on self', () => {
    expect(typeof self.onmessage).toBe('function')
  })

  it('replies with the message version and one positioned node per input node', () => {
    const nodes = [
      { id: 'a', radius: 10 },
      { id: 'b', radius: 10 },
      { id: 'c', radius: 10 }
    ]
    const result = run({ v: 7, nodes, edges: [{ id: 'ab', source: 'a', target: 'b' }] })

    expect(result.v).toBe(7)
    expect(result.nodes.map((n) => n.id)).toEqual(['a', 'b', 'c'])
    result.nodes.forEach((n) => {
      expect(Number.isFinite(n.x)).toBe(true)
      expect(Number.isFinite(n.y)).toBe(true)
    })
  })

  it('keeps nodes from overlapping (collision radius + padding)', () => {
    const nodes = Array.from({ length: 8 }, (_, i) => ({ id: String(i), radius: 20 }))
    const result = run({ nodes, edges: [] })

    for (let i = 0; i < result.nodes.length; i++) {
      for (let j = i + 1; j < result.nodes.length; j++) {
        expect(distance(result.nodes[i], result.nodes[j])).toBeGreaterThan(40)
      }
    }
  })

  it('pulls linked nodes closer together than unlinked ones', () => {
    const make = () => [
      { id: 'a', radius: 10 },
      { id: 'b', radius: 10 },
      { id: 'c', radius: 10 }
    ]
    const result = run({ nodes: make(), edges: [{ id: 'ab', source: 'a', target: 'b' }] })
    const [a, b, c] = result.nodes

    expect(distance(a, b)).toBeLessThan(distance(a, c))
    expect(distance(a, b)).toBeLessThan(distance(b, c))
  })

  it('respects linkDistance', () => {
    const edges = [{ id: 'ab', source: 'a', target: 'b' }]
    const nodes = () => [
      { id: 'a', radius: 5 },
      { id: 'b', radius: 5 }
    ]
    const short = run({ nodes: nodes(), edges: [...edges], options: { linkDistance: 60 } })
    const long = run({ nodes: nodes(), edges: [...edges], options: { linkDistance: 180 } })

    expect(distance(long.nodes[0], long.nodes[1])).toBeGreaterThan(distance(short.nodes[0], short.nodes[1]) * 1.5)
  })

  it('accepts an explicit linkStrength', () => {
    const result = run({
      nodes: [
        { id: 'a', radius: 5 },
        { id: 'b', radius: 5 }
      ],
      edges: [{ id: 'ab', source: 'a', target: 'b' }],
      options: { linkStrength: 0.5 }
    })
    expect(result.nodes).toHaveLength(2)
    result.nodes.forEach((n) => expect(Number.isFinite(n.x)).toBe(true))
  })

  it('a stronger centerStrength keeps the graph more compact', () => {
    const nodes = () => Array.from({ length: 6 }, (_, i) => ({ id: String(i), radius: 10 }))
    const spread = (positions: Position[]) => Math.max(...positions.map((n) => Math.hypot(n.x, n.y)))

    const loose = run({ nodes: nodes(), edges: [], options: { centerStrength: 0.001 } })
    const tight = run({ nodes: nodes(), edges: [], options: { centerStrength: 0.5 } })
    expect(spread(tight.nodes)).toBeLessThan(spread(loose.nodes))
  })

  it('handles an empty graph', () => {
    expect(run({ nodes: [], edges: [] }).nodes).toEqual([])
  })

  it('honors fixed positions (fx / fy)', () => {
    const result = run({
      nodes: [
        { id: 'a', radius: 10, fx: 100, fy: -50 },
        { id: 'b', radius: 10 }
      ],
      edges: [{ id: 'ab', source: 'a', target: 'b' }]
    })
    expect(result.nodes[0].x).toBe(100)
    expect(result.nodes[0].y).toBe(-50)
  })
})
