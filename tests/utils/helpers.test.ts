import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  Async,
  animationFrameLoop,
  batch,
  identity,
  interpolate,
  isNumber,
  isString,
  noop,
  throttle,
  throttleAnimationFrame
} from '../../src/utils/helpers'

describe('[Utils - helpers]', () => {
  describe('noop / identity / type guards', () => {
    it('noop returns undefined', () => {
      expect(noop()).toBeUndefined()
    })

    it('identity returns its argument by reference', () => {
      const value = { a: 1 }
      expect(identity(value)).toBe(value)
    })

    it('isNumber', () => {
      expect(isNumber(1)).toBe(true)
      expect(isNumber(0)).toBe(true)
      expect(isNumber(NaN)).toBe(true) // typeof NaN === 'number'
      expect(isNumber('1')).toBe(false)
      expect(isNumber(undefined)).toBe(false)
      expect(isNumber(null)).toBe(false)
    })

    it('isString', () => {
      expect(isString('')).toBe(true)
      expect(isString('a')).toBe(true)
      expect(isString(1)).toBe(false)
      expect(isString(undefined)).toBe(false)
      expect(isString(['a'])).toBe(false)
    })
  })

  describe('timers', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    describe('throttle', () => {
      it('invokes the callback once, trailing, with the first call args', () => {
        const cb = vi.fn()
        const throttled = throttle(cb, 100)

        throttled(1)
        throttled(2)
        throttled(3)

        expect(cb).not.toHaveBeenCalled()
        vi.advanceTimersByTime(99)
        expect(cb).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1)
        expect(cb).toHaveBeenCalledTimes(1)
        expect(cb).toHaveBeenCalledWith(1)
      })

      it('allows another invocation after the window elapses', () => {
        const cb = vi.fn()
        const throttled = throttle(cb, 50)

        throttled('a')
        vi.advanceTimersByTime(50)
        throttled('b')
        vi.advanceTimersByTime(50)

        expect(cb).toHaveBeenCalledTimes(2)
        expect(cb).toHaveBeenNthCalledWith(1, 'a')
        expect(cb).toHaveBeenNthCalledWith(2, 'b')
      })
    })

    describe('batch', () => {
      it('collects every argument in the window and flushes them together', () => {
        const cb = vi.fn()
        const batched = batch<number>(cb, 100)

        batched(1)
        batched(2)
        batched(3)

        expect(cb).not.toHaveBeenCalled()
        vi.advanceTimersByTime(100)
        expect(cb).toHaveBeenCalledTimes(1)
        expect(cb).toHaveBeenCalledWith([1, 2, 3])
      })

      it('starts a fresh batch after flushing', () => {
        const cb = vi.fn()
        const batched = batch<string>(cb, 10)

        batched('a')
        vi.advanceTimersByTime(10)
        batched('b')
        batched('c')
        vi.advanceTimersByTime(10)

        expect(cb).toHaveBeenNthCalledWith(1, ['a'])
        expect(cb).toHaveBeenNthCalledWith(2, ['b', 'c'])
      })
    })
  })

  describe('animation frames', () => {
    let frames: Map<number, FrameRequestCallback>
    let nextId: number

    const flushFrame = (time = 0) => {
      const pending = [...frames.entries()]
      frames.clear()
      pending.forEach(([, cb]) => cb(time))
    }

    beforeEach(() => {
      frames = new Map()
      nextId = 1
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
        const id = nextId++
        frames.set(id, cb)
        return id
      })
      vi.stubGlobal('cancelAnimationFrame', (id: number) => {
        frames.delete(id)
      })
    })

    afterEach(() => {
      vi.unstubAllGlobals()
    })

    describe('animationFrameLoop', () => {
      it('calls back every frame with the frame time until cancelled', () => {
        const cb = vi.fn()
        const cancel = animationFrameLoop(cb)

        flushFrame(16)
        flushFrame(32)
        expect(cb).toHaveBeenNthCalledWith(1, 16)
        expect(cb).toHaveBeenNthCalledWith(2, 32)

        cancel()
        flushFrame(48)
        expect(cb).toHaveBeenCalledTimes(2)
      })
    })

    describe('throttleAnimationFrame', () => {
      it('calls through immediately on the leading edge', () => {
        const cb = vi.fn()
        const throttled = throttleAnimationFrame(cb)

        throttled(1)
        expect(cb).toHaveBeenCalledTimes(1)
        expect(cb).toHaveBeenCalledWith(1)
      })

      it('drops intermediate calls and replays only the last on the trailing edge', () => {
        const cb = vi.fn()
        const throttled = throttleAnimationFrame(cb)

        throttled(1)
        throttled(2)
        throttled(3)
        expect(cb).toHaveBeenCalledTimes(1)

        flushFrame()
        expect(cb).toHaveBeenCalledTimes(2)
        expect(cb).toHaveBeenLastCalledWith(3)
      })

      it('does not replay when there were no calls during the frame, and re-opens afterwards', () => {
        const cb = vi.fn()
        const throttled = throttleAnimationFrame(cb)

        throttled('a')
        flushFrame()
        expect(cb).toHaveBeenCalledTimes(1)

        throttled('b')
        expect(cb).toHaveBeenCalledTimes(2)
        expect(cb).toHaveBeenLastCalledWith('b')
      })
    })
  })

  describe('interpolate', () => {
    it('eases between from and to and reports done at the duration', () => {
      const step = interpolate(0, 100, 100)
      const values: number[] = []
      let result = step(0)

      while (!result.done) {
        values.push(result.value)
        result = step(0)
      }

      expect(result).toEqual({ done: true, value: 100 })
      expect(values.length).toBeGreaterThan(0)
      values.forEach((value) => {
        expect(value).toBeGreaterThanOrEqual(0)
        expect(value).toBeLessThanOrEqual(100)
      })
      // monotonically non-decreasing when moving up
      for (let i = 1; i < values.length; i++) {
        expect(values[i]).toBeGreaterThanOrEqual(values[i - 1])
      }
    })

    it('enforces a minimum 20ms step per call', () => {
      // duration 40 => with a 20ms floor, a zero dt finishes on the second call
      const step = interpolate(0, 10, 40)
      expect(step(0).done).toBe(false)
      expect(step(0)).toEqual({ done: true, value: 10 })
    })

    it('uses the supplied dt when it exceeds the floor', () => {
      const step = interpolate(0, 10, 100)
      expect(step(100)).toEqual({ done: true, value: 10 })
    })

    it('interpolates downwards', () => {
      const step = interpolate(100, 0, 100)
      const first = step(20)
      expect(first.done).toBe(false)
      expect(first.value).toBeLessThan(100)
      expect(first.value).toBeGreaterThan(0)
    })
  })

  describe('Async', () => {
    it('resolves synchronously when the executor resolves synchronously', () => {
      const onResolved = vi.fn()
      Async<string, Error>((resolve) => resolve('done'))(onResolved)
      expect(onResolved).toHaveBeenCalledWith('done')
    })

    it('is lazy: the executor does not run until invoked, and runs once per invocation', () => {
      const executor = vi.fn(() => undefined)
      const task = Async<string, Error>(executor)

      expect(executor).not.toHaveBeenCalled()
      task()
      task()
      expect(executor).toHaveBeenCalledTimes(2)
    })

    it('routes rejections to onRejected', () => {
      const onResolved = vi.fn()
      const onRejected = vi.fn()
      const error = new Error('nope')
      Async<string, Error>((_, reject) => reject(error))(onResolved, onRejected)

      expect(onResolved).not.toHaveBeenCalled()
      expect(onRejected).toHaveBeenCalledWith(error)
    })

    it('tolerates missing handlers', () => {
      expect(() => Async<string, Error>((resolve) => resolve('x'))()).not.toThrow()
      expect(() => Async<string, Error>((_, reject) => reject(new Error('x')))()).not.toThrow()
    })

    it('suppresses results after cancellation and runs the executor cleanup', () => {
      vi.useFakeTimers()
      try {
        const onResolved = vi.fn()
        const cleanup = vi.fn()
        const cancel = Async<string, Error>((resolve) => {
          const timeout = setTimeout(() => resolve('late'), 100)
          return () => {
            clearTimeout(timeout)
            cleanup()
          }
        })(onResolved)

        cancel()
        vi.advanceTimersByTime(200)

        expect(cleanup).toHaveBeenCalledTimes(1)
        expect(onResolved).not.toHaveBeenCalled()
      } finally {
        vi.useRealTimers()
      }
    })

    it('suppresses a late resolve even when the executor returns no cleanup', () => {
      let resolveLater: (value: string) => void = () => {}
      const onResolved = vi.fn()
      const cancel = Async<string, Error>((resolve) => {
        resolveLater = resolve
      })(onResolved)

      cancel()
      resolveLater('late')
      expect(onResolved).not.toHaveBeenCalled()
    })

    it('suppresses a late reject after cancellation', () => {
      let rejectLater: (error: Error) => void = () => {}
      const onRejected = vi.fn()
      const cancel = Async<string, Error>((_, reject) => {
        rejectLater = reject
      })(undefined, onRejected)

      cancel()
      rejectLater(new Error('late'))
      expect(onRejected).not.toHaveBeenCalled()
    })
  })
})
