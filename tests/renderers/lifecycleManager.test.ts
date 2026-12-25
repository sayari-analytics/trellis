import { describe, expect, it, vi } from 'vitest'
import LifecycleManager from '../../src/renderers/webgl/LifecycleManager'
import ObjectManager from '../../src/renderers/webgl/objects/ObjectManager'

const managers = ['nodes', 'icons', 'edges', 'arrows', 'labels', 'interactions'] as const

describe('[Renderer - LifecycleManager]', () => {
  it('owns one ObjectManager per renderable kind', () => {
    const lifecycle = new LifecycleManager()
    for (const name of managers) {
      expect(lifecycle[name]).toBeInstanceOf(ObjectManager)
    }
  })

  it('does not share managers between instances', () => {
    const a = new LifecycleManager()
    const b = new LifecycleManager()
    for (const name of managers) {
      expect(a[name]).not.toBe(b[name])
    }
  })

  it('render() flushes every manager exactly once, in draw order', () => {
    const lifecycle = new LifecycleManager()
    const calls: string[] = []
    for (const name of managers) {
      vi.spyOn(lifecycle[name], 'render').mockImplementation(() => {
        calls.push(name)
      })
    }

    lifecycle.render()
    expect(calls).toEqual(['nodes', 'icons', 'edges', 'arrows', 'labels', 'interactions'])
  })

  it('render() applies queued operations through the real managers', () => {
    const lifecycle = new LifecycleManager()
    const object = { mounted: false, mount: vi.fn(), unmount: vi.fn(), delete: vi.fn() }
    lifecycle.edges.mount(object as never)

    expect(object.mount).not.toHaveBeenCalled()
    lifecycle.render()
    expect(object.mount).toHaveBeenCalledTimes(1)
  })

  it('enforces per-manager batch limits', () => {
    const lifecycle = new LifecycleManager()
    const objects = Array.from({ length: 2500 }, () => ({ mounted: false, mount: vi.fn(), unmount: vi.fn(), delete: vi.fn() }))
    objects.forEach((object) => lifecycle.nodes.mount(object as never))

    lifecycle.render()
    expect(objects.filter((o) => o.mount.mock.calls.length > 0)).toHaveLength(2000) // nodes limit

    lifecycle.render()
    expect(objects.filter((o) => o.mount.mock.calls.length > 0)).toHaveLength(2500)
  })
})
