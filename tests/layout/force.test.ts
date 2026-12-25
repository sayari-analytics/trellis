import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Edge, Node } from '../../src/types'

/**
 * Force.Layout runs d3-force inside a Web Worker built from a Blob. Neither Worker nor URL.createObjectURL
 * exist in happy-dom, so this suite stubs them with a fake worker and asserts the protocol between the
 * layout wrapper and the worker (versioning, promise resolution, error and cleanup handling).
 */
class FakeWorker {
  static instances: FakeWorker[] = []

  messages: any[] = []
  onerror: ((error: unknown) => void) | null = null
  terminated = false
  private listeners = new Set<(event: { data: any }) => void>()

  constructor(public url: string) {
    FakeWorker.instances.push(this)
  }

  postMessage(message: any) {
    this.messages.push(message)
  }

  addEventListener(type: string, listener: (event: { data: any }) => void) {
    if (type === 'message') this.listeners.add(listener)
  }

  removeEventListener(type: string, listener: (event: { data: any }) => void) {
    if (type === 'message') this.listeners.delete(listener)
  }

  terminate() {
    this.terminated = true
  }

  get listenerCount() {
    return this.listeners.size
  }

  emit(data: any) {
    for (const listener of [...this.listeners]) listener({ data })
  }
}

const node = (id: string): Node => ({ id, radius: 10 })
const edge = (id: string, source: string, target: string): Edge => ({ id, source, target })

describe('[Layout - Force]', () => {
  let Force: typeof import('../../src/layout/force')
  let createObjectURL: ReturnType<typeof vi.spyOn>
  let revokeObjectURL: ReturnType<typeof vi.spyOn>

  beforeEach(async () => {
    FakeWorker.instances = []
    vi.stubGlobal('Worker', FakeWorker)
    // Spy on the static methods instead of replacing the URL global: vitest itself uses URL at runtime,
    // so stubbing the whole constructor breaks the test runner (vitest >= 4).
    createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:fake-worker')
    revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.resetModules()
    Force = await import('../../src/layout/force')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('exposes the default layout options', () => {
    expect(Force.LAYOUT_OPTIONS).toEqual({
      nodeStrength: -600,
      linkDistance: 180,
      linkStrength: undefined,
      centerStrength: 0.02,
      nodePadding: 8,
      tick: 300
    })
  })

  it('spawns a worker from a blob URL when the layout is created', () => {
    Force.Layout()
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(FakeWorker.instances).toHaveLength(1)
    expect(FakeWorker.instances[0].url).toBe('blob:fake-worker')
  })

  it('posts nodes, edges, options and an incrementing version to the worker', () => {
    const layout = Force.Layout()
    const worker = FakeWorker.instances[0]
    const nodes = [node('a'), node('b')]
    const edges = [edge('ab', 'a', 'b')]

    void layout({ nodes, edges, options: { tick: 10 } })
    void layout({ nodes, edges })

    expect(worker.messages).toEqual([
      { nodes, edges, options: { tick: 10 }, v: 0 },
      { nodes, edges, options: undefined, v: 1 }
    ])
  })

  it("resolves with the worker's nodes and the original edges when the version matches", async () => {
    const layout = Force.Layout()
    const worker = FakeWorker.instances[0]
    const edges = [edge('ab', 'a', 'b')]
    const positioned = [
      { id: 'a', radius: 10, x: 1, y: 2 },
      { id: 'b', radius: 10, x: 3, y: 4 }
    ]

    const promise = layout({ nodes: [node('a'), node('b')], edges })
    worker.emit({ v: 0, nodes: positioned })

    const result = await promise
    expect(result.nodes).toBe(positioned)
    expect(result.edges).toBe(edges)
  })

  it('ignores messages for other versions and removes its listener once resolved', async () => {
    const layout = Force.Layout()
    const worker = FakeWorker.instances[0]

    const first = layout({ nodes: [node('a')], edges: [] })
    const second = layout({ nodes: [node('a')], edges: [] })
    expect(worker.listenerCount).toBe(2)

    worker.emit({ v: 1, nodes: [{ id: 'a', radius: 10, x: 9, y: 9 }] })
    await expect(second).resolves.toMatchObject({ nodes: [{ x: 9, y: 9 }] })
    expect(worker.listenerCount).toBe(1)

    worker.emit({ v: 0, nodes: [{ id: 'a', radius: 10, x: 1, y: 1 }] })
    await expect(first).resolves.toMatchObject({ nodes: [{ x: 1, y: 1 }] })
    expect(worker.listenerCount).toBe(0)
  })

  it('rejects when the worker reports an error', async () => {
    const layout = Force.Layout()
    const worker = FakeWorker.instances[0]
    const promise = layout({ nodes: [node('a')], edges: [] })

    const error = new Error('worker blew up')
    worker.onerror?.(error)

    await expect(promise).rejects.toBe(error)
  })

  it('delete() terminates the worker and revokes the blob URL', () => {
    const layout = Force.Layout()
    layout.delete()

    expect(FakeWorker.instances[0].terminated).toBe(true)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:fake-worker')
  })

  it('each Layout() gets its own worker and version counter', () => {
    const one = Force.Layout()
    const two = Force.Layout()
    void one({ nodes: [], edges: [] })
    void two({ nodes: [], edges: [] })

    expect(FakeWorker.instances).toHaveLength(2)
    expect(FakeWorker.instances[0].messages[0].v).toBe(0)
    expect(FakeWorker.instances[1].messages[0].v).toBe(0)
  })
})
