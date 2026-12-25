import { describe, expect, it, vi } from 'vitest'
import ObjectManager from '../../src/renderers/webgl/objects/ObjectManager'
import type { RenderObjectLifecycle } from '../../src/types'

const createObject = (mounted = false) => {
  const object = {
    mounted,
    mount: vi.fn(() => {
      object.mounted = true
      return object
    }),
    unmount: vi.fn(() => {
      object.mounted = false
      return object
    }),
    delete: vi.fn()
  }
  return object as RenderObjectLifecycle & typeof object
}

describe('[Renderer - ObjectManager]', () => {
  it('does nothing until render() is called', () => {
    const manager = new ObjectManager(10)
    const object = createObject()
    manager.mount(object)
    expect(object.mount).not.toHaveBeenCalled()
  })

  it('applies queued mount / unmount / delete operations on render()', () => {
    const manager = new ObjectManager(10)
    const a = createObject()
    const b = createObject(true)
    const c = createObject(true)

    manager.mount(a)
    manager.unmount(b)
    manager.delete(c)
    manager.render()

    expect(a.mount).toHaveBeenCalledTimes(1)
    expect(b.unmount).toHaveBeenCalledTimes(1)
    expect(c.delete).toHaveBeenCalledTimes(1)
  })

  it('consumes operations: a second render() does not re-apply them', () => {
    const manager = new ObjectManager(10)
    const object = createObject()
    manager.mount(object)
    manager.render()
    manager.render()
    expect(object.mount).toHaveBeenCalledTimes(1)
  })

  it('coalesces repeated operations on one object to the last one queued', () => {
    const manager = new ObjectManager(10)
    const object = createObject()

    manager.mount(object)
    manager.unmount(object)
    manager.render()

    expect(object.mount).not.toHaveBeenCalled()
    expect(object.unmount).toHaveBeenCalledTimes(1)
  })

  it('delete overrides an earlier mount', () => {
    const manager = new ObjectManager(10)
    const object = createObject()
    manager.mount(object)
    manager.delete(object)
    manager.render()

    expect(object.mount).not.toHaveBeenCalled()
    expect(object.delete).toHaveBeenCalledTimes(1)
  })

  it('processes at most `limit` operations per render, oldest first, carrying the rest over', () => {
    const manager = new ObjectManager(2)
    const objects = [createObject(), createObject(), createObject(), createObject(), createObject()]
    objects.forEach((object) => manager.mount(object))

    manager.render()
    expect(objects.map((o) => o.mount.mock.calls.length)).toEqual([1, 1, 0, 0, 0])

    manager.render()
    expect(objects.map((o) => o.mount.mock.calls.length)).toEqual([1, 1, 1, 1, 0])

    manager.render()
    expect(objects.map((o) => o.mount.mock.calls.length)).toEqual([1, 1, 1, 1, 1])
  })

  describe('isMounted', () => {
    it('reflects a pending mount even before render()', () => {
      const manager = new ObjectManager(10)
      const object = createObject()
      manager.mount(object)
      expect(manager.isMounted(object)).toBe(true)
    })

    it('reflects a pending unmount or delete as not mounted', () => {
      const manager = new ObjectManager(10)
      const a = createObject(true)
      const b = createObject(true)
      manager.unmount(a)
      manager.delete(b)
      expect(manager.isMounted(a)).toBe(false)
      expect(manager.isMounted(b)).toBe(false)
    })

    it("falls back to the object's own mounted flag when nothing is pending", () => {
      const manager = new ObjectManager(10)
      expect(manager.isMounted(createObject(true))).toBe(true)
      expect(manager.isMounted(createObject(false))).toBe(false)
    })
  })
})
