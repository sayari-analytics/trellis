import { beforeEach, describe, expect, it, vi } from 'vitest'

const { instances, MockRenderer } = vi.hoisted(() => {
  const instances: any[] = []
  class MockRenderer {
    options: any
    imageResult: Promise<Blob> = Promise.resolve(new Blob(['png']))
    updateArg: any
    delete = vi.fn()
    constructor(options: any) {
      this.options = options
      instances.push(this)
    }
    update(arg: any) {
      this.updateArg = arg
      return this
    }
    image() {
      return this.imageResult
    }
  }
  return { instances, MockRenderer }
})

vi.mock('../../src/renderers/webgl', () => ({ Renderer: MockRenderer }))

import { Renderer } from '../../src/renderers/image'

describe('[Renderer - image]', () => {
  beforeEach(() => {
    instances.length = 0
  })

  const graph = (options = {}) => ({
    nodes: [{ id: 'a', radius: 10 }],
    edges: [],
    options: { width: 300, height: 200, ...options }
  })

  it('renders into a detached container sized from the options', async () => {
    await Renderer()(graph())
    expect(instances).toHaveLength(1)
    expect(instances[0].options.container).toBeInstanceOf(HTMLDivElement)
    expect(instances[0].options.container.isConnected).toBe(false)
    expect(instances[0].options).toMatchObject({ width: 300, height: 200 })
  })

  it('passes nodes and edges through and forwards viewport / output options', async () => {
    const input = graph({ x: 5, y: 6, zoom: 2, resolution: 3, mimetype: 'image/jpeg' })
    await Renderer()(input)

    const arg = instances[0].updateArg
    expect(arg.nodes).toBe(input.nodes)
    expect(arg.edges).toBe(input.edges)
    expect(arg.options).toMatchObject({ width: 300, height: 200, x: 5, y: 6, zoom: 2, resolution: 3, mimetype: 'image/jpeg' })
  })

  it('always disables animation so the snapshot reflects the final state', async () => {
    await Renderer()(graph())
    expect(instances[0].updateArg.options).toMatchObject({
      animateNodePosition: false,
      animateNodeRadius: false,
      animateViewport: false
    })
  })

  it('overrides caller-supplied animation options', async () => {
    await Renderer()(graph({ animateNodePosition: true, animateViewport: true } as never))
    expect(instances[0].updateArg.options.animateNodePosition).toBe(false)
    expect(instances[0].updateArg.options.animateViewport).toBe(false)
  })

  it('resolves to the rendered image and deletes the renderer afterwards', async () => {
    const result = await Renderer()(graph())
    expect(result).toBeInstanceOf(Blob)
    expect(instances[0].delete).toHaveBeenCalledTimes(1)
  })

  it('each call uses a fresh renderer', async () => {
    const render = Renderer()
    await render(graph())
    await render(graph())
    expect(instances).toHaveLength(2)
    expect(instances[0]).not.toBe(instances[1])
  })

  it('propagates image() failures to the caller', async () => {
    const original = MockRenderer.prototype.image
    MockRenderer.prototype.image = () => Promise.reject(new Error('gl lost'))
    try {
      await expect(Renderer()(graph())).rejects.toThrow('gl lost')
    } finally {
      MockRenderer.prototype.image = original
    }
  })

  // KNOWN LEAK: renderer.delete() only runs in the success `.then`, so a failed image() leaves the WebGL
  // renderer (and its GL context) alive.
  it.fails('deletes the renderer even when image() fails', async () => {
    const original = MockRenderer.prototype.image
    MockRenderer.prototype.image = () => Promise.reject(new Error('gl lost'))
    try {
      await Renderer()(graph()).catch(() => undefined)
      expect(instances[0].delete).toHaveBeenCalledTimes(1)
    } finally {
      MockRenderer.prototype.image = original
    }
  })
})
