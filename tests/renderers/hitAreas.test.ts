import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Circle, Container, Polygon } from 'pixi.js'
import { EdgeHitArea } from '../../src/renderers/webgl/interaction/edgeHitArea'
import { NodeHitArea } from '../../src/renderers/webgl/interaction/nodeHitArea'

const handlers = () => ({
  pointerEnter: vi.fn(),
  pointerDown: vi.fn(),
  pointerUp: vi.fn(),
  pointerLeave: vi.fn()
})

const inner = (area: NodeHitArea | EdgeHitArea) => (area as unknown as { hitArea: Container }).hitArea

describe('[Renderer - NodeHitArea]', () => {
  let container: Container
  let renderer: ReturnType<typeof handlers>
  let area: NodeHitArea

  beforeEach(() => {
    container = new Container()
    renderer = handlers()
    area = new NodeHitArea(container, renderer as never)
  })

  it('starts unmounted and static (interactive)', () => {
    expect(area.mounted).toBe(false)
    expect(container.children).toHaveLength(0)
    expect(inner(area).eventMode).toBe('static')
  })

  it('update() sets a circular hit area at the node position', () => {
    area.update(100, 50, 10)
    const hit = inner(area).hitArea as Circle

    expect(hit).toBeInstanceOf(Circle)
    expect(hit.contains(100, 50)).toBe(true)
    expect(hit.contains(109, 50)).toBe(true)
    expect(hit.contains(111, 50)).toBe(false)
    expect(hit.contains(0, 0)).toBe(false)
  })

  it('update() returns the instance for chaining and replaces the previous area', () => {
    expect(area.update(0, 0, 5)).toBe(area)
    area.update(200, 200, 5)
    const hit = inner(area).hitArea as Circle
    expect(hit.contains(0, 0)).toBe(false)
    expect(hit.contains(200, 200)).toBe(true)
  })

  it('mount() adds to the container exactly once, unmount() removes it', () => {
    area.mount().mount()
    expect(area.mounted).toBe(true)
    expect(container.children).toEqual([inner(area)])

    area.unmount().unmount()
    expect(area.mounted).toBe(false)
    expect(container.children).toHaveLength(0)
  })

  it('delete() unmounts and destroys the hit area', () => {
    area.mount()
    const hit = inner(area)
    expect(area.delete()).toBeUndefined()

    expect(area.mounted).toBe(false)
    expect(container.children).toHaveLength(0)
    expect(hit.destroyed).toBe(true)
  })

  it('routes pointer events to the node renderer', () => {
    const hit = inner(area)
    hit.emit('pointerenter', {} as never)
    hit.emit('pointerdown', {} as never)
    hit.emit('pointerup', {} as never)
    hit.emit('pointercancel', {} as never)
    hit.emit('pointerleave', {} as never)

    expect(renderer.pointerEnter).toHaveBeenCalledTimes(1)
    expect(renderer.pointerDown).toHaveBeenCalledTimes(1)
    expect(renderer.pointerUp).toHaveBeenCalledTimes(2) // pointerup and pointercancel
    expect(renderer.pointerLeave).toHaveBeenCalledTimes(1)
  })
})

describe('[Renderer - EdgeHitArea]', () => {
  let container: Container
  let renderer: ReturnType<typeof handlers>
  let area: EdgeHitArea

  beforeEach(() => {
    container = new Container()
    renderer = handlers()
    area = new EdgeHitArea(container, renderer as never)
  })

  const points = () => (inner(area).hitArea as Polygon).points

  it('starts unmounted and static (interactive)', () => {
    expect(area.mounted).toBe(false)
    expect(inner(area).eventMode).toBe('static')
  })

  it('update() builds a rectangle around a horizontal segment, 2px minimum half-width', () => {
    area.update(0, 0, 10, 0, 1, 0)
    const [x0, y0, x1, y1, x2, y2, x3, y3] = points()

    expect(x0).toBeCloseTo(0)
    expect(y0).toBeCloseTo(2)
    expect(x1).toBeCloseTo(0)
    expect(y1).toBeCloseTo(-2)
    expect(x2).toBeCloseTo(10)
    expect(y2).toBeCloseTo(-2)
    expect(x3).toBeCloseTo(10)
    expect(y3).toBeCloseTo(2)
  })

  it('uses the edge width as the half-width when it exceeds the minimum', () => {
    area.update(0, 0, 10, 0, 6, 0)
    const polygon = inner(area).hitArea as Polygon

    expect(polygon.contains(5, 5.5)).toBe(true)
    expect(polygon.contains(5, 6.5)).toBe(false)
  })

  it('contains points along the segment and rejects points beyond its ends or sides', () => {
    area.update(0, 0, 10, 0, 1, 0)
    const polygon = inner(area).hitArea as Polygon

    expect(polygon.contains(5, 0)).toBe(true)
    expect(polygon.contains(5, 1.9)).toBe(true)
    expect(polygon.contains(5, 2.5)).toBe(false)
    expect(polygon.contains(-1, 0)).toBe(false)
    expect(polygon.contains(11, 0)).toBe(false)
  })

  it('follows the segment orientation (theta)', () => {
    // vertical segment, theta = π/2
    area.update(0, 0, 0, 10, 1, Math.PI / 2)
    const polygon = inner(area).hitArea as Polygon

    expect(polygon.contains(0, 5)).toBe(true)
    expect(polygon.contains(1.9, 5)).toBe(true)
    expect(polygon.contains(2.5, 5)).toBe(false)
  })

  it('update() returns the instance for chaining', () => {
    expect(area.update(0, 0, 1, 1, 1, 0)).toBe(area)
  })

  it('mount() inserts at the bottom of the container (index 0), idempotently', () => {
    const other = new Container()
    container.addChild(other)

    area.mount().mount()
    expect(area.mounted).toBe(true)
    expect(container.children).toHaveLength(2)
    expect(container.getChildIndex(inner(area))).toBe(0)

    area.unmount().unmount()
    expect(area.mounted).toBe(false)
    expect(container.children).toEqual([other])
  })

  it('delete() removes the hit area from the container and destroys it', () => {
    area.mount()
    const hit = inner(area)
    expect(area.delete()).toBeUndefined()

    expect(container.children).toHaveLength(0)
    expect(hit.destroyed).toBe(true)
  })

  // KNOWN INCONSISTENCY: NodeHitArea.delete() goes through unmount() (clearing `mounted`), but
  // EdgeHitArea.delete() removes the child directly and leaves `mounted === true` on a destroyed object.
  it.fails('delete() clears the mounted flag', () => {
    area.mount()
    area.delete()
    expect(area.mounted).toBe(false)
  })

  it('routes pointer events to the edge renderer', () => {
    const hit = inner(area)
    hit.emit('pointerenter', {} as never)
    hit.emit('pointerdown', {} as never)
    hit.emit('pointerup', {} as never)
    hit.emit('pointercancel', {} as never)
    hit.emit('pointerleave', {} as never)

    expect(renderer.pointerEnter).toHaveBeenCalledTimes(1)
    expect(renderer.pointerDown).toHaveBeenCalledTimes(1)
    expect(renderer.pointerUp).toHaveBeenCalledTimes(2)
    expect(renderer.pointerLeave).toHaveBeenCalledTimes(1)
  })
})
