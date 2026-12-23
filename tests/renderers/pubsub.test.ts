import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Publisher } from '../../src/renderers/webgl/loaders/PubSub'

const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('[Renderer - PubSub]', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const subscriber = () => ({ resolve: vi.fn(), reject: vi.fn() })

  describe('Publisher construction', () => {
    it('starts the async loader immediately when the sync loader has nothing', () => {
      const loader = vi.fn(() => new Promise<string>(() => {}))
      new Publisher(loader, () => null)
      expect(loader).toHaveBeenCalledTimes(1)
    })

    it('skips the async loader when the sync loader returns an asset', () => {
      const loader = vi.fn(async () => 'async')
      const publisher = new Publisher(loader, () => 'sync')

      expect(loader).not.toHaveBeenCalled()
      expect(publisher.completed).toBe(true)
    })

    it('treats an absent sync loader as a cache miss', () => {
      const loader = vi.fn(async () => 'async')
      new Publisher(loader)
      expect(loader).toHaveBeenCalledTimes(1)
    })
  })

  describe('subscribe', () => {
    it('resolves synchronously when the asset is already available', () => {
      const publisher = new Publisher(
        async () => 'async',
        () => 'cached'
      )
      const sub = subscriber()
      publisher.subscribe(sub)

      expect(sub.resolve).toHaveBeenCalledWith('cached')
      expect(publisher.subscribers.size).toBe(0)
    })

    it('notifies all pending subscribers once loading completes', async () => {
      const { promise, resolve } = deferred<string>()
      const publisher = new Publisher(() => promise)
      const a = subscriber()
      const b = subscriber()
      publisher.subscribe(a)
      publisher.subscribe(b)

      expect(publisher.loading).toBe(true)
      resolve('loaded')
      await flush()

      expect(a.resolve).toHaveBeenCalledWith('loaded')
      expect(b.resolve).toHaveBeenCalledWith('loaded')
      expect(publisher.completed).toBe(true)
      expect(publisher.loading).toBe(false)
      expect(publisher.subscribers.size).toBe(0)
    })

    it('resolves late subscribers immediately after completion', async () => {
      const publisher = new Publisher(async () => 'loaded')
      await flush()

      const late = subscriber()
      publisher.subscribe(late)
      expect(late.resolve).toHaveBeenCalledWith('loaded')
    })

    it('notifies subscribers of a loader failure, and logs a warning', async () => {
      const { promise, reject } = deferred<string>()
      const publisher = new Publisher(() => promise)
      const sub = subscriber()
      publisher.subscribe(sub)

      const error = new Error('boom')
      reject(error)
      await flush()

      expect(sub.reject).toHaveBeenCalledWith(error)
      expect(sub.resolve).not.toHaveBeenCalled()
      expect(console.warn).toHaveBeenCalledWith(error)
      expect(publisher.completed).toBe(true)
    })

    it('rejects late subscribers immediately after a failure', async () => {
      const error = new Error('boom')
      const publisher = new Publisher<string>(async () => {
        throw error
      })
      await flush()

      const late = subscriber()
      publisher.subscribe(late)
      expect(late.reject).toHaveBeenCalledWith(error)
    })

    it('does not register subscribers on a cancelled publisher', () => {
      const publisher = new Publisher(() => new Promise<string>(() => {}))
      publisher.cancel()

      const sub = subscriber()
      publisher.subscribe(sub)
      expect(publisher.subscribers.size).toBe(0)
      expect(sub.resolve).not.toHaveBeenCalled()
      expect(sub.reject).not.toHaveBeenCalled()
    })
  })

  describe('unsubscribe', () => {
    it('removes the subscriber so it is not notified', async () => {
      const { promise, resolve } = deferred<string>()
      const publisher = new Publisher(() => promise)
      const kept = subscriber()
      const removed = subscriber()
      publisher.subscribe(kept)
      publisher.subscribe(removed).unsubscribe()

      resolve('loaded')
      await flush()

      expect(kept.resolve).toHaveBeenCalledWith('loaded')
      expect(removed.resolve).not.toHaveBeenCalled()
    })

    it('is idempotent', () => {
      const publisher = new Publisher(() => new Promise<string>(() => {}))
      const subscription = publisher.subscribe(subscriber())
      subscription.unsubscribe()
      expect(() => subscription.unsubscribe()).not.toThrow()
      expect(publisher.subscribers.size).toBe(0)
    })

    it('is a no-op after the publisher completed or was cancelled', async () => {
      const completed = new Publisher(async () => 'done')
      const sub = completed.subscribe(subscriber())
      await flush()
      expect(() => sub.unsubscribe()).not.toThrow()

      const cancelled = new Publisher(() => new Promise<string>(() => {}))
      const sub2 = cancelled.subscribe(subscriber())
      cancelled.cancel()
      expect(() => sub2.unsubscribe()).not.toThrow()
    })
  })

  describe('cancel', () => {
    it('drops subscribers and suppresses notifications when the load later finishes', async () => {
      const { promise, resolve } = deferred<string>()
      const publisher = new Publisher(() => promise)
      const sub = subscriber()
      publisher.subscribe(sub)

      publisher.cancel()
      expect(publisher.cancelled).toBe(true)
      expect(publisher.loading).toBe(false)

      resolve('loaded')
      await flush()
      expect(sub.resolve).not.toHaveBeenCalled()
    })

    it('still records the loaded asset so a later subscription (if any) resolves', async () => {
      const { promise, resolve } = deferred<string>()
      const publisher = new Publisher(() => promise)
      publisher.cancel()
      resolve('loaded')
      await flush()

      expect(publisher.completed).toBe(true)
      const sub = subscriber()
      publisher.subscribe(sub)
      expect(sub.resolve).toHaveBeenCalledWith('loaded')
    })

    it('suppresses error notifications after cancellation', async () => {
      const { promise, reject } = deferred<string>()
      const publisher = new Publisher(() => promise)
      const sub = subscriber()
      publisher.subscribe(sub)
      publisher.cancel()

      reject(new Error('late'))
      await flush()
      expect(sub.reject).not.toHaveBeenCalled()
    })
  })

  describe('loading', () => {
    it('is false with no subscribers even while the loader is in flight', () => {
      const publisher = new Publisher(() => new Promise<string>(() => {}))
      expect(publisher.loading).toBe(false)
    })

    it('is true only while there are subscribers and the load is in flight', () => {
      const publisher = new Publisher(() => new Promise<string>(() => {}))
      const subscription = publisher.subscribe(subscriber())
      expect(publisher.loading).toBe(true)
      subscription.unsubscribe()
      expect(publisher.loading).toBe(false)
    })
  })
})
