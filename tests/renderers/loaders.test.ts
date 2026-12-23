import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { cache, loadAsset, fontLoad } = vi.hoisted(() => ({
  cache: new Map<string, unknown>(),
  loadAsset: vi.fn(),
  fontLoad: vi.fn()
}))

vi.mock('pixi.js', () => ({
  Assets: {
    cache: { has: (url: string) => cache.has(url), get: (url: string) => cache.get(url) },
    load: loadAsset
  }
}))

vi.mock('fontfaceobserver', () => ({
  default: class FontFaceObserverMock {
    constructor(
      public family: string,
      public options: unknown
    ) {}
    load(text: unknown, timeout: number) {
      return fontLoad(this.family, this.options, text, timeout)
    }
  }
}))

import AssetLoader from '../../src/renderers/webgl/loaders/AssetLoader'
import AssetManager from '../../src/renderers/webgl/loaders/AssetManager'
import FontLoader from '../../src/renderers/webgl/loaders/FontLoader'

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('[Renderer - loaders]', () => {
  let fontsCheck: ReturnType<typeof vi.fn>

  beforeEach(() => {
    cache.clear()
    loadAsset.mockReset()
    fontLoad.mockReset()
    fontsCheck = vi.fn(() => false)
    Object.defineProperty(document, 'fonts', { value: { check: fontsCheck }, configurable: true })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    Reflect.deleteProperty(document, 'fonts')
    vi.restoreAllMocks()
  })

  describe('FontLoader (static helpers)', () => {
    it('sanitize keeps only the first family in a stack', () => {
      expect(FontLoader.sanitize('Roboto, Helvetica, sans-serif')).toBe('Roboto')
      expect(FontLoader.sanitize('Roboto')).toBe('Roboto')
    })

    it('isGenericFont identifies generic families, even at the head of a stack', () => {
      expect(FontLoader.isGenericFont('sans-serif')).toBe(true)
      expect(FontLoader.isGenericFont('monospace, Courier')).toBe(true)
      expect(FontLoader.isGenericFont('Roboto')).toBe(false)
      expect(FontLoader.isGenericFont('Roboto, sans-serif')).toBe(false)
    })

    it('toFontString builds a CSS font shorthand from the first family', () => {
      expect(FontLoader.toFontString('Roboto, sans-serif', 'bold')).toBe('bold 1em Roboto')
      expect(FontLoader.toFontString('Roboto', 400)).toBe('400 1em Roboto')
    })

    it('available is always true for generic fonts without asking the browser', () => {
      expect(FontLoader.available('serif')).toBe(true)
      expect(fontsCheck).not.toHaveBeenCalled()
    })

    it('available defers to document.fonts.check for custom fonts, defaulting to normal weight', () => {
      fontsCheck.mockReturnValueOnce(true)
      expect(FontLoader.available('Roboto')).toBe(true)
      expect(fontsCheck).toHaveBeenCalledWith('normal 1em Roboto')

      fontsCheck.mockReturnValueOnce(false)
      expect(FontLoader.available('Roboto', 700)).toBe(false)
      expect(fontsCheck).toHaveBeenLastCalledWith('700 1em Roboto')
    })
  })

  describe('FontLoader (loading)', () => {
    it('resolves immediately when the font is already available', () => {
      fontsCheck.mockReturnValue(true)
      const resolve = vi.fn()
      new FontLoader().load({ fontFamily: 'Roboto', resolve })

      expect(resolve).toHaveBeenCalledWith(true)
      expect(fontLoad).not.toHaveBeenCalled()
    })

    it('loads via FontFaceObserver and resolves subscribers', async () => {
      fontLoad.mockResolvedValue(undefined)
      const resolve = vi.fn()
      new FontLoader().load({ fontFamily: 'Roboto', fontWeight: 700, timeout: 1234, resolve })
      await flush()

      expect(fontLoad).toHaveBeenCalledWith('Roboto', { weight: 700 }, null, 1234)
      expect(resolve).toHaveBeenCalledWith(true)
    })

    it('converts numeric-string weights to numbers for the observer', async () => {
      fontLoad.mockResolvedValue(undefined)
      new FontLoader().load({ fontFamily: 'Roboto', fontWeight: '600' })
      await flush()
      expect(fontLoad.mock.calls[0][1]).toEqual({ weight: 600 })
    })

    it('keeps keyword weights as strings', async () => {
      fontLoad.mockResolvedValue(undefined)
      new FontLoader().load({ fontFamily: 'Roboto', fontWeight: 'bold' })
      await flush()
      expect(fontLoad.mock.calls[0][1]).toEqual({ weight: 'bold' })
    })

    it('uses a 10s default timeout', async () => {
      fontLoad.mockResolvedValue(undefined)
      new FontLoader().load({ fontFamily: 'Roboto' })
      await flush()
      expect(fontLoad.mock.calls[0][3]).toBe(10000)
    })

    it('rejects with a descriptive error when the font fails to load', async () => {
      fontLoad.mockRejectedValue(new Error('timeout'))
      const reject = vi.fn()
      new FontLoader().load({ fontFamily: 'Roboto', fontWeight: 'bold', reject })
      await flush()

      expect(reject).toHaveBeenCalledTimes(1)
      expect(reject.mock.calls[0][0]).toBeInstanceOf(Error)
      expect(reject.mock.calls[0][0].message).toBe('Error loading font: bold 1em Roboto')
    })

    it('shares one load among concurrent requests for the same font and weight', async () => {
      fontLoad.mockResolvedValue(undefined)
      const loader = new FontLoader()
      const a = vi.fn()
      const b = vi.fn()
      loader.load({ fontFamily: 'Roboto', resolve: a })
      loader.load({ fontFamily: 'Roboto', resolve: b })
      await flush()

      expect(fontLoad).toHaveBeenCalledTimes(1)
      expect(a).toHaveBeenCalledWith(true)
      expect(b).toHaveBeenCalledWith(true)
    })

    it('loads separately for different weights', async () => {
      fontLoad.mockResolvedValue(undefined)
      const loader = new FontLoader()
      loader.load({ fontFamily: 'Roboto', fontWeight: 400 })
      loader.load({ fontFamily: 'Roboto', fontWeight: 700 })
      await flush()
      expect(fontLoad).toHaveBeenCalledTimes(2)
    })

    it('reports loading while subscribers are waiting, and not after cancel()', () => {
      fontLoad.mockReturnValue(new Promise(() => {}))
      const loader = new FontLoader()
      loader.load({ fontFamily: 'Roboto' })
      expect(loader.loading).toBe(true)

      loader.cancel()
      expect(loader.loading).toBe(false)
    })

    it('unsubscribe prevents the callback from firing', async () => {
      let finish!: () => void
      fontLoad.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
      const resolve = vi.fn()
      new FontLoader().load({ fontFamily: 'Roboto', resolve }).unsubscribe()
      finish()
      await flush()
      expect(resolve).not.toHaveBeenCalled()
    })
  })

  describe('AssetLoader', () => {
    it('static get returns the cached texture or null', () => {
      cache.set('a.png', 'TEXTURE')
      expect(AssetLoader.get('a.png')).toBe('TEXTURE')
      expect(AssetLoader.get('missing.png')).toBeNull()
    })

    it('resolves synchronously from the pixi cache without loading', () => {
      cache.set('a.png', 'TEXTURE')
      const resolve = vi.fn()
      new AssetLoader().load({ url: 'a.png', resolve })

      expect(resolve).toHaveBeenCalledWith('TEXTURE')
      expect(loadAsset).not.toHaveBeenCalled()
    })

    it('loads via pixi Assets and resolves subscribers', async () => {
      loadAsset.mockResolvedValue('LOADED')
      const resolve = vi.fn()
      new AssetLoader().load({ url: 'b.png', resolve })
      await flush()

      expect(loadAsset).toHaveBeenCalledWith('b.png')
      expect(resolve).toHaveBeenCalledWith('LOADED')
    })

    it('deduplicates concurrent loads of the same url', async () => {
      loadAsset.mockResolvedValue('LOADED')
      const loader = new AssetLoader()
      const a = vi.fn()
      const b = vi.fn()
      loader.load({ url: 'b.png', resolve: a })
      loader.load({ url: 'b.png', resolve: b })
      await flush()

      expect(loadAsset).toHaveBeenCalledTimes(1)
      expect(a).toHaveBeenCalledWith('LOADED')
      expect(b).toHaveBeenCalledWith('LOADED')
    })

    it('rejects with a descriptive error when loading fails', async () => {
      loadAsset.mockRejectedValue(new Error('404'))
      const reject = vi.fn()
      new AssetLoader().load({ url: 'bad.png', reject })
      await flush()

      expect(reject.mock.calls[0][0].message).toBe('Error loading asset: bad.png')
    })

    it('tolerates omitted callbacks', async () => {
      loadAsset.mockResolvedValue('LOADED')
      expect(() => new AssetLoader().load({ url: 'c.png' })).not.toThrow()
      await flush()
    })

    it('loading is true while a subscriber waits and false after cancel()', () => {
      loadAsset.mockReturnValue(new Promise(() => {}))
      const loader = new AssetLoader()
      loader.load({ url: 'd.png' })
      expect(loader.loading).toBe(true)

      loader.cancel()
      expect(loader.loading).toBe(false)
    })

    it('after cancel(), a new load starts a fresh request', async () => {
      loadAsset.mockResolvedValue('LOADED')
      const loader = new AssetLoader()
      loader.load({ url: 'e.png' })
      loader.cancel()
      loader.load({ url: 'e.png' })
      await flush()
      expect(loadAsset).toHaveBeenCalledTimes(2)
    })
  })

  describe('AssetManager', () => {
    it('shouldLoadFont is false without a fontFamily', () => {
      const manager = new AssetManager()
      expect(manager.shouldLoadFont(undefined)).toBe(false)
      expect(manager.shouldLoadFont({})).toBe(false)
    })

    it('shouldLoadFont is false for generic or already-available fonts', () => {
      const manager = new AssetManager()
      expect(manager.shouldLoadFont({ fontFamily: 'sans-serif' })).toBe(false)

      fontsCheck.mockReturnValue(true)
      expect(manager.shouldLoadFont({ fontFamily: 'Roboto' })).toBe(false)
    })

    it('shouldLoadFont is true for a custom font the browser does not have', () => {
      fontsCheck.mockReturnValue(false)
      expect(new AssetManager().shouldLoadFont({ fontFamily: 'Roboto', fontWeight: 700 })).toBe(true)
      expect(fontsCheck).toHaveBeenCalledWith('700 1em Roboto')
    })

    it('checkAssetCache proxies the pixi cache', () => {
      cache.set('a.png', 'TEXTURE')
      const manager = new AssetManager()
      expect(manager.checkAssetCache('a.png')).toBe('TEXTURE')
      expect(manager.checkAssetCache('nope.png')).toBeNull()
    })

    it('loadUrl and loadFont are bound to their loaders', async () => {
      loadAsset.mockResolvedValue('LOADED')
      fontLoad.mockResolvedValue(undefined)
      const manager = new AssetManager()
      const onUrl = vi.fn()
      const onFont = vi.fn()
      const { loadUrl, loadFont } = manager // detached on purpose: must remain bound

      loadUrl({ url: 'z.png', resolve: onUrl })
      loadFont({ fontFamily: 'Roboto', resolve: onFont })
      await flush()

      expect(onUrl).toHaveBeenCalledWith('LOADED')
      expect(onFont).toHaveBeenCalledWith(true)
    })

    it('loading reflects either loader, and cancel() cancels both', () => {
      loadAsset.mockReturnValue(new Promise(() => {}))
      fontLoad.mockReturnValue(new Promise(() => {}))
      const manager = new AssetManager()
      expect(manager.loading).toBe(false)

      manager.loadUrl({ url: 'p.png' })
      expect(manager.loading).toBe(true)
      manager.cancel()
      expect(manager.loading).toBe(false)

      manager.loadFont({ fontFamily: 'Roboto' })
      expect(manager.loading).toBe(true)
      manager.cancel()
      expect(manager.loading).toBe(false)
    })
  })
})
