import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Container } from 'pixi.js'
import { Zoom } from '../../src/renderers/webgl/interaction/zoom'
import { Drag } from '../../src/renderers/webgl/interaction/drag'

/**
 * Zoom and Drag only touch a small surface of the Renderer, so they are exercised against a fake renderer
 * that uses a real pixi Container as `root` (so local/global coordinate math is the real thing).
 */
const createRenderer = (overrides: Record<string, unknown> = {}) => {
  const root = new Container()
  return {
    root,
    container: { style: { cursor: '' } },
    eventSystem: {
      mapPositionToPoint: (point: { x: number; y: number }, clientX: number, clientY: number) => {
        point.x = clientX
        point.y = clientY
      }
    },
    x: 0,
    y: 0,
    zoom: 1,
    minZoom: 0.1,
    maxZoom: 10,
    onViewportWheel: vi.fn(),
    onViewportDrag: vi.fn(),
    onViewportDragStart: vi.fn(),
    onViewportDragEnd: vi.fn(),
    ...overrides
  }
}

const wheelEvent = (init: Partial<{ deltaY: number; deltaMode: number; clientX: number; clientY: number }> = {}) => ({
  deltaY: -100,
  deltaMode: 0,
  clientX: 0,
  clientY: 0,
  preventDefault: vi.fn(),
  stopPropagation: vi.fn(),
  ...init
})

describe('[Renderer - Zoom interaction]', () => {
  let renderer: ReturnType<typeof createRenderer>
  let zoom: Zoom

  beforeEach(() => {
    renderer = createRenderer()
    zoom = new Zoom(renderer as never)
  })

  it('does nothing (and does not swallow the event) when no onViewportWheel handler is set', () => {
    renderer = createRenderer({ onViewportWheel: undefined })
    zoom = new Zoom(renderer as never)
    const event = wheelEvent()

    zoom.wheel(event as never)
    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(zoom.zooming).toBe(false)
  })

  it('prevents default scrolling and emits a viewportWheel event', () => {
    const event = wheelEvent()
    zoom.wheel(event as never)

    expect(event.preventDefault).toHaveBeenCalled()
    expect(event.stopPropagation).toHaveBeenCalled()
    expect(renderer.onViewportWheel).toHaveBeenCalledTimes(1)
    expect(renderer.onViewportWheel.mock.calls[0][0].type).toBe('viewportWheel')
    expect(zoom.zooming).toBe(true)
  })

  it('zooms in for negative deltaY and out for positive deltaY, by 2^(1.1 * deltaY / 500)', () => {
    zoom.wheel(wheelEvent({ deltaY: -100 }) as never)
    zoom.wheel(wheelEvent({ deltaY: 100 }) as never)

    const [zoomIn, zoomOut] = renderer.onViewportWheel.mock.calls.map(([event]) => event)
    expect(zoomIn.dz).toBeCloseTo(Math.pow(2, 1.1 * 0.2) - 1)
    expect(zoomOut.dz).toBeCloseTo(Math.pow(2, -1.1 * 0.2) - 1)
    expect(zoomIn.dz).toBeGreaterThan(0)
    expect(zoomOut.dz).toBeLessThan(0)
  })

  it('treats line-based wheel deltas (deltaMode != 0) as 20x larger', () => {
    zoom.wheel(wheelEvent({ deltaY: -1, deltaMode: 0 }) as never)
    zoom.wheel(wheelEvent({ deltaY: -1, deltaMode: 1 }) as never)

    const [pixels, lines] = renderer.onViewportWheel.mock.calls.map(([event]) => event)
    expect(Math.abs(lines.dz)).toBeGreaterThan(Math.abs(pixels.dz) * 10)
  })

  it('scales dz from the current zoom level', () => {
    renderer = createRenderer({ zoom: 2 })
    zoom = new Zoom(renderer as never)
    zoom.wheel(wheelEvent({ deltaY: -100 }) as never)

    expect(renderer.onViewportWheel.mock.calls[0][0].dz).toBeCloseTo(2 * (Math.pow(2, 1.1 * 0.2) - 1))
  })

  it('keeps the point under the cursor fixed: reports a zero pan when zooming at the origin', () => {
    zoom.wheel(wheelEvent({ clientX: 0, clientY: 0 }) as never)
    const event = renderer.onViewportWheel.mock.calls[0][0]
    expect(event.dx).toBeCloseTo(0)
    expect(event.dy).toBeCloseTo(0)
    expect(event.x).toBeCloseTo(0)
    expect(event.y).toBeCloseTo(0)
  })

  it('pans to compensate when zooming away from the origin', () => {
    // client coordinates are halved (device pixel ratio) before mapping into the scene
    zoom.wheel(wheelEvent({ deltaY: -100, clientX: 200, clientY: 100 }) as never)
    const event = renderer.onViewportWheel.mock.calls[0][0]
    const zoomEnd = Math.pow(2, 1.1 * 0.2)

    expect(event.x).toBeCloseTo(100)
    expect(event.y).toBeCloseTo(50)
    expect(event.clientX).toBe(200)
    expect(event.clientY).toBe(100)
    expect(event.dx).toBeCloseTo((100 * (zoomEnd - 1)) / zoomEnd)
    expect(event.dy).toBeCloseTo((50 * (zoomEnd - 1)) / zoomEnd)
  })

  it('leaves the root scale untouched (the consumer applies the zoom)', () => {
    zoom.wheel(wheelEvent({ clientX: 40, clientY: 40 }) as never)
    expect(renderer.root.scale.x).toBe(1)
    expect(renderer.root.scale.y).toBe(1)
  })

  it('clamps the resulting zoom to maxZoom', () => {
    renderer = createRenderer({ zoom: 9.9, maxZoom: 10 })
    zoom = new Zoom(renderer as never)
    zoom.wheel(wheelEvent({ deltaY: -1000 }) as never)

    expect(renderer.onViewportWheel.mock.calls[0][0].dz).toBeCloseTo(10 - 9.9)
  })

  it('clamps the resulting zoom to minZoom', () => {
    renderer = createRenderer({ zoom: 0.11, minZoom: 0.1 })
    zoom = new Zoom(renderer as never)
    zoom.wheel(wheelEvent({ deltaY: 1000 }) as never)

    expect(renderer.onViewportWheel.mock.calls[0][0].dz).toBeCloseTo(0.1 - 0.11)
  })

  it('emits nothing when already at the max zoom and zooming in, or at the min zoom and zooming out', () => {
    renderer = createRenderer({ zoom: 10, maxZoom: 10 })
    new Zoom(renderer as never).wheel(wheelEvent({ deltaY: -100 }) as never)
    expect(renderer.onViewportWheel).not.toHaveBeenCalled()

    renderer = createRenderer({ zoom: 0.1, minZoom: 0.1 })
    new Zoom(renderer as never).wheel(wheelEvent({ deltaY: 100 }) as never)
    expect(renderer.onViewportWheel).not.toHaveBeenCalled()
  })

  it('still allows zooming back out from the max zoom', () => {
    renderer = createRenderer({ zoom: 10, maxZoom: 10 })
    new Zoom(renderer as never).wheel(wheelEvent({ deltaY: 100 }) as never)
    expect(renderer.onViewportWheel).toHaveBeenCalledTimes(1)
  })

  it('swallows the event but emits nothing while paused, and resumes afterwards', () => {
    const event = wheelEvent()
    zoom.pause()
    zoom.wheel(event as never)

    expect(event.preventDefault).toHaveBeenCalled()
    expect(renderer.onViewportWheel).not.toHaveBeenCalled()
    expect(zoom.zooming).toBe(false)

    zoom.resume()
    zoom.wheel(wheelEvent() as never)
    expect(renderer.onViewportWheel).toHaveBeenCalledTimes(1)
  })
})

describe('[Renderer - Drag interaction]', () => {
  let renderer: ReturnType<typeof createRenderer>
  let drag: Drag

  const pointer = (x: number, y: number, pointerId = 1) => ({
    global: { x, y },
    pointerId,
    clientX: x,
    clientY: y,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: true
  })

  beforeEach(() => {
    renderer = createRenderer()
    drag = new Drag(renderer as never)
  })

  it('is inert without an onViewportDrag handler', () => {
    renderer = createRenderer({ onViewportDrag: undefined })
    drag = new Drag(renderer as never)

    drag.down(pointer(0, 0) as never)
    drag.move(pointer(50, 50) as never)
    drag.up(pointer(50, 50) as never)

    expect(renderer.container.style.cursor).toBe('')
    expect(renderer.onViewportDragStart).not.toHaveBeenCalled()
    expect(drag.dragging).toBe(false)
  })

  it('sets a move cursor on press and restores it on release', () => {
    drag.down(pointer(0, 0) as never)
    expect(renderer.container.style.cursor).toBe('move')
    drag.up(pointer(0, 0) as never)
    expect(renderer.container.style.cursor).toBe('auto')
  })

  it('ignores movement below the 5px threshold', () => {
    drag.down(pointer(0, 0) as never)
    drag.move(pointer(4, 4) as never)

    expect(drag.dragging).toBe(false)
    expect(renderer.onViewportDragStart).not.toHaveBeenCalled()
    expect(renderer.onViewportDrag).not.toHaveBeenCalled()
  })

  it('starts dragging once either axis crosses the threshold, firing start then drag', () => {
    drag.down(pointer(0, 0) as never)
    drag.move(pointer(10, 0) as never)

    expect(drag.dragging).toBe(true)
    expect(renderer.onViewportDragStart).toHaveBeenCalledTimes(1)
    expect(renderer.onViewportDrag).toHaveBeenCalledTimes(1)
    expect(renderer.onViewportDragStart.mock.invocationCallOrder[0]).toBeLessThan(renderer.onViewportDrag.mock.invocationCallOrder[0])
  })

  it('reports the scene delta (inverse of pointer motion, divided by zoom) and modifier keys', () => {
    renderer = createRenderer({ zoom: 2 })
    drag = new Drag(renderer as never)

    drag.down(pointer(100, 100) as never)
    drag.move(pointer(80, 90) as never)

    expect(renderer.onViewportDrag).toHaveBeenCalledWith({
      type: 'viewportDrag',
      x: 80,
      y: 90,
      clientX: 80,
      clientY: 90,
      dx: 10,
      dy: 5,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: true
    })
  })

  it('does not fire start again after the first drag event, and measures deltas from the previous move', () => {
    drag.down(pointer(0, 0) as never)
    drag.move(pointer(10, 0) as never)
    drag.move(pointer(13, 0) as never) // below the threshold, but already dragging

    expect(renderer.onViewportDragStart).toHaveBeenCalledTimes(1)
    expect(renderer.onViewportDrag).toHaveBeenCalledTimes(2)
    expect(renderer.onViewportDrag.mock.calls[1][0].dx).toBe(-3)
  })

  it('converts pointer position to scene coordinates through the root transform', () => {
    renderer.root.scale.set(2)
    drag.down(pointer(0, 0) as never)
    drag.move(pointer(40, 20) as never)

    const event = renderer.onViewportDrag.mock.calls[0][0]
    expect(event.x).toBeCloseTo(20)
    expect(event.y).toBeCloseTo(10)
  })

  it('ignores moves from a different pointer', () => {
    drag.down(pointer(0, 0, 1) as never)
    drag.move(pointer(50, 50, 2) as never)
    expect(renderer.onViewportDrag).not.toHaveBeenCalled()
  })

  it('ignores moves when no press was recorded', () => {
    drag.move(pointer(50, 50) as never)
    expect(renderer.onViewportDrag).not.toHaveBeenCalled()
  })

  it('fires dragEnd on release only if a drag actually happened, then resets', () => {
    drag.down(pointer(0, 0) as never)
    drag.up(pointer(1, 1) as never) // click, not drag
    expect(renderer.onViewportDragEnd).not.toHaveBeenCalled()

    drag.down(pointer(0, 0) as never)
    drag.move(pointer(20, 0) as never)
    drag.up(pointer(20, 0) as never)

    expect(renderer.onViewportDragEnd).toHaveBeenCalledTimes(1)
    expect(renderer.onViewportDragEnd.mock.calls[0][0]).toMatchObject({ type: 'viewportDrag', x: 20, y: 0, dx: 0, dy: 0 })
    expect(drag.dragging).toBe(false)

    // a stray move after release must not resume the drag
    drag.move(pointer(100, 100) as never)
    expect(renderer.onViewportDrag).toHaveBeenCalledTimes(1)
  })

  it('pause() disables press, move and release; resume() re-enables them', () => {
    drag.pause()
    drag.down(pointer(0, 0) as never)
    drag.move(pointer(50, 50) as never)
    expect(renderer.onViewportDrag).not.toHaveBeenCalled()
    expect(renderer.container.style.cursor).toBe('')

    drag.resume()
    drag.down(pointer(0, 0) as never)
    drag.move(pointer(50, 50) as never)
    expect(renderer.onViewportDrag).toHaveBeenCalledTimes(1)
  })
})
