import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Container, Sprite, Texture } from 'pixi.js'
import { LineSegment } from '../../src/renderers/webgl/objects/lineSegment'

const sprite = (line: LineSegment) => (line as unknown as { lineSegment: Sprite }).lineSegment

describe('[Renderer - LineSegment]', () => {
  let container: Container
  let line: LineSegment

  beforeEach(() => {
    // Texture.WHITE lazily draws a 2d canvas, which happy-dom doesn't implement: substitute the (canvas-free) empty texture
    vi.spyOn(Texture, 'WHITE', 'get').mockReturnValue(Texture.EMPTY)
    container = new Container()
    line = new LineSegment(container)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts unmounted', () => {
    expect(line.mounted).toBe(false)
    expect(container.children).toHaveLength(0)
  })

  it('update() stretches a sprite from the start point to the end point', () => {
    line.update(10, 20, 10, 120, 4, 0xff0000, 0.5)
    const s = sprite(line)

    expect(s.x).toBe(10)
    expect(s.y).toBe(20)
    expect(s.width).toBe(4)
    expect(s.height).toBe(100) // distance
    expect(s.alpha).toBe(0.5)
    expect(s.anchor.x).toBe(0.5)
    expect(s.anchor.y).toBe(0)
  })

  it.each([
    ['+x', [100, 0], [1, 0]],
    ['+y', [0, 100], [0, 1]],
    ['-x', [-100, 0], [-1, 0]],
    ['-y', [0, -100], [0, -1]],
    ['diagonal', [30, 40], [0.6, 0.8]]
  ])('update() rotates the sprite so its length runs along the segment (%s)', (_name, [dx, dy], [ux, uy]) => {
    line.update(0, 0, dx, dy, 2, 0x000000, 1)
    // an unrotated sprite extends along +y (anchor is at the top); rotating (0, 1) by r gives (-sin r, cos r)
    const r = sprite(line).rotation
    expect(-Math.sin(r)).toBeCloseTo(ux)
    expect(Math.cos(r)).toBeCloseTo(uy)
  })

  it('update() applies the tint', () => {
    line.update(0, 0, 1, 1, 1, 0x00ff00, 1)
    expect(sprite(line).tint).toBe(0x00ff00)
  })

  it('update() returns the instance for chaining', () => {
    expect(line.update(0, 0, 1, 1, 1, 0, 1)).toBe(line)
  })

  it('mount() adds the sprite once and unmount() removes it', () => {
    line.mount().mount()
    expect(line.mounted).toBe(true)
    expect(container.children).toEqual([sprite(line)])

    line.unmount().unmount()
    expect(line.mounted).toBe(false)
    expect(container.children).toHaveLength(0)
  })

  it('delete() unmounts and destroys the sprite', () => {
    line.mount()
    const s = sprite(line)
    expect(line.delete()).toBeUndefined()

    expect(line.mounted).toBe(false)
    expect(container.children).toHaveLength(0)
    expect(s.destroyed).toBe(true)
  })
})
