import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Decelerate } from '../../src/renderers/webgl/interaction/decelerate'

type FakeRenderer = {
  x: number
  y: number
  dragInertia: number
  onViewportDrag?: ReturnType<typeof vi.fn>
}

const createRenderer = (overrides: Partial<FakeRenderer> = {}): FakeRenderer => ({
  x: 0,
  y: 0,
  dragInertia: 0.9,
  onViewportDrag: vi.fn(),
  ...overrides
})

describe('[Renderer - Decelerate]', () => {
  let now: number

  beforeEach(() => {
    now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const drag = (renderer: FakeRenderer, decelerate: Decelerate, from: [number, number], to: [number, number], ms: number) => {
    renderer.x = from[0]
    renderer.y = from[1]
    decelerate.down()
    decelerate.move()
    now += ms
    renderer.x = to[0]
    renderer.y = to[1]
    decelerate.move()
    decelerate.up()
  }

  it('does nothing and reports not decelerating before any drag', () => {
    const renderer = createRenderer()
    const decelerate = new Decelerate(renderer as never)
    decelerate.update(16)

    expect(renderer.onViewportDrag).not.toHaveBeenCalled()
    expect(decelerate.decelerating).toBe(false)
  })

  it('emits a viewportDragDecelarate event with velocity-scaled deltas after a flick', () => {
    const renderer = createRenderer()
    const decelerate = new Decelerate(renderer as never)

    // 100px over 50ms => 2 px/ms
    drag(renderer, decelerate, [0, 0], [100, 0], 50)
    decelerate.update(10)

    expect(decelerate.decelerating).toBe(true)
    expect(renderer.onViewportDrag).toHaveBeenCalledTimes(1)
    expect(renderer.onViewportDrag).toHaveBeenCalledWith({
      type: 'viewportDragDecelarate',
      dx: 2 * 10 * 8,
      dy: 0
    })
  })

  it('tracks both axes independently', () => {
    const renderer = createRenderer()
    const decelerate = new Decelerate(renderer as never)

    drag(renderer, decelerate, [0, 0], [50, -100], 50)
    decelerate.update(5)

    const event = renderer.onViewportDrag!.mock.calls[0][0]
    expect(event.dx).toBeCloseTo(1 * 5 * 8)
    expect(event.dy).toBeCloseTo(-2 * 5 * 8)
  })

  it('decays velocity by dragInertia on each update until it drops below the minimum speed, then stops', () => {
    const renderer = createRenderer({ dragInertia: 0.5 })
    const decelerate = new Decelerate(renderer as never)
    drag(renderer, decelerate, [0, 0], [10, 0], 50) // 0.2 px/ms

    const dxs: number[] = []
    for (let i = 0; i < 20 && (i === 0 || decelerate.decelerating); i++) {
      decelerate.update(10)
      const calls = renderer.onViewportDrag!.mock.calls
      if (decelerate.decelerating) dxs.push(calls[calls.length - 1][0].dx)
    }

    expect(dxs.length).toBeGreaterThan(1)
    for (let i = 1; i < dxs.length; i++) {
      expect(dxs[i]).toBeCloseTo(dxs[i - 1] * 0.5)
    }
    expect(decelerate.decelerating).toBe(false)
  })

  it('ignores slow releases: only samples within the last 100ms count', () => {
    const renderer = createRenderer()
    const decelerate = new Decelerate(renderer as never)

    renderer.x = 0
    decelerate.down()
    decelerate.move()
    now += 500 // pointer sat still for a long time before release
    renderer.x = 5
    decelerate.up()
    decelerate.update(10)

    expect(renderer.onViewportDrag).not.toHaveBeenCalled()
    expect(decelerate.decelerating).toBe(false)
  })

  it('resets accumulated velocity on a new press', () => {
    const renderer = createRenderer()
    const decelerate = new Decelerate(renderer as never)
    drag(renderer, decelerate, [0, 0], [100, 0], 50)

    decelerate.down()
    decelerate.update(10)
    expect(renderer.onViewportDrag).not.toHaveBeenCalled()
  })

  it('is inert when the renderer has no onViewportDrag handler', () => {
    const renderer = createRenderer({ onViewportDrag: undefined })
    const decelerate = new Decelerate(renderer as never)
    drag(renderer, decelerate, [0, 0], [100, 0], 50)

    expect(() => decelerate.update(10)).not.toThrow()
    expect(decelerate.decelerating).toBe(false)
  })

  it('is inert when dragInertia is 0', () => {
    const renderer = createRenderer({ dragInertia: 0 })
    const decelerate = new Decelerate(renderer as never)
    drag(renderer, decelerate, [0, 0], [100, 0], 50)
    decelerate.update(10)

    expect(renderer.onViewportDrag).not.toHaveBeenCalled()
  })

  it('pause() disables recording and updates; resume() re-enables them', () => {
    const renderer = createRenderer()
    const decelerate = new Decelerate(renderer as never)

    decelerate.pause()
    drag(renderer, decelerate, [0, 0], [100, 0], 50)
    decelerate.update(10)
    expect(renderer.onViewportDrag).not.toHaveBeenCalled()

    decelerate.resume()
    drag(renderer, decelerate, [0, 0], [100, 0], 50)
    decelerate.update(10)
    expect(renderer.onViewportDrag).toHaveBeenCalledTimes(1)
  })

  it('keeps working across more than 60 recorded moves (ring buffer trimming)', () => {
    const renderer = createRenderer()
    const decelerate = new Decelerate(renderer as never)

    renderer.x = 0
    decelerate.down()
    for (let i = 0; i < 150; i++) {
      now += 1
      renderer.x += 1
      decelerate.move()
    }
    decelerate.up()
    decelerate.update(10)

    expect(renderer.onViewportDrag).toHaveBeenCalledTimes(1)
    expect(renderer.onViewportDrag!.mock.calls[0][0].dx).toBeGreaterThan(0)
  })
})
