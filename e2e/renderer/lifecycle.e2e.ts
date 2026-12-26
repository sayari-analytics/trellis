import { expect, test } from '@playwright/test'
import { colorStats, expectStats, mount, openHarness, type TestNode } from '../harness'
import { hex } from '../helpers'

const RED = hex('#ff0000')
const node: TestNode = { id: 'a', x: 0, y: 0, radius: 20, style: { color: '#ff0000', stroke: [{ color: '#ff0000', width: 1 }] } }

test.describe('[Renderer] lifecycle', () => {
  test('the constructor rejects a container that is not a <div>', async ({ page }) => {
    const { finish } = await openHarness(page)
    const message = await page.evaluate(() => {
      try {
        new (window as any).trellis.renderers.WebGL.Renderer({ container: document.createElement('span'), width: 100, height: 100 })
        return 'no error'
      } catch (error) {
        return (error as Error).message
      }
    })
    expect(message).toBe('container must be an instance of HTMLDivElement')
    await finish()
  })

  test('the canvas is sized to width × height in CSS pixels at 2× resolution', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { width: 320, height: 200, nodes: [node] })
    await expect(canvas).toHaveCount(1)
    expect(await canvas.boundingBox()).toMatchObject({ width: 320, height: 200 })
    expect(await canvas.evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([640, 400])
    await finish()
  })

  test('delete() removes the canvas and stops drawing', async ({ page }) => {
    const { canvas, finish } = await openHarness(page)
    await mount(page, { nodes: [node] })
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'drawn')
    const box = (await canvas.boundingBox())!

    await page.evaluate(() => (window as any).harness.delete())
    await expect(canvas).toHaveCount(0)
    // nothing left painted where the canvas was
    expect((await colorStats(page, page.locator('body'), RED, { region: box })).count).toBe(0)
    await finish()
  })

  test('creating and deleting many renderers releases their WebGL contexts', async ({ page }) => {
    // each cycle creates a WebGL context and draws a frame; slow under load
    test.setTimeout(90_000)
    const { canvas, finish } = await openHarness(page)
    const warnings: string[] = []
    page.on('console', (message) => {
      if (/WebGL/i.test(message.text())) warnings.push(`${message.type()}: ${message.text()}`)
    })
    // Chrome keeps at most ~16 live WebGL contexts and evicts the oldest with a console warning, so a leak shows up
    // well before 20 cycles
    for (let i = 0; i < 20; i++) {
      await mount(page, { nodes: [node] })
    }
    await expectStats(page, canvas, RED, (s) => s.count > 0, 'last renderer still draws')
    expect(warnings).toEqual([])
    expect(await page.locator('#graph canvas').count()).toBe(1)
    await finish()
  })

  test('the image renderer produces a non-empty image of the graph (#168)', async ({ page }) => {
    test.fail(true, 'https://github.com/sayari-analytics/trellis/issues/168: WebGL Renderer.image() is a stub that resolves an empty Blob')
    const { finish } = await openHarness(page)
    const result = await page.evaluate(async (node) => {
      const render = (window as any).trellis.renderers.Image.Renderer()
      const blob: Blob = await render({ nodes: [node], edges: [], options: { width: 200, height: 200 } })
      return { size: blob.size, type: blob.type }
    }, node)
    expect(result.size).toBeGreaterThan(0)
    expect(result.type).toMatch(/^image\//)
    await finish()
  })
})
