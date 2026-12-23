import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Download from '../../src/bindings/native/download'
import * as Selection from '../../src/bindings/native/selection'
import * as Zoom from '../../src/bindings/native/zoom'

const pointerDown = (el: HTMLElement) => (el.onpointerdown as (e: unknown) => void)?.({})

// DOM implementations differ on whether `#eee` is read back as `#eee` or `rgb(238, 238, 238)`: normalize through a probe
const css = (property: 'background' | 'color', value: string) => {
  const probe = document.createElement('div')
  probe.style[property] = value
  return probe.style[property]
}

describe('[Bindings - native]', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
  })

  describe('Zoom', () => {
    it('clampZoom bounds the zoom level', () => {
      expect(Zoom.clampZoom(0.1, 5, 1)).toBe(1)
      expect(Zoom.clampZoom(0.1, 5, 0)).toBe(0.1)
      expect(Zoom.clampZoom(0.1, 5, 10)).toBe(5)
    })

    it('mounts a hidden control container and makes the host relatively positioned', () => {
      Zoom.Control({ container })
      expect(container.style.position).toBe('relative')
      const control = container.firstElementChild as HTMLElement
      expect(control.style.display).toBe('none')
      expect(control.style.position).toBe('absolute')
    })

    it('renders accessible zoom in / out buttons', () => {
      Zoom.Control({ container })
      const buttons = container.querySelectorAll('button')
      expect(buttons).toHaveLength(2)
      expect(buttons[0].getAttribute('aria-label')).toBe('Zoom in')
      expect(buttons[0].textContent).toBe('＋')
      expect(buttons[1].getAttribute('aria-label')).toBe('Zoom out')
      expect(buttons[1].textContent).toBe('－')
    })

    it('reveals the control and applies defaults when configured', () => {
      const update = Zoom.Control({ container })
      update({})
      const control = container.firstElementChild as HTMLElement

      expect(control.style.display).toBe('block')
      expect(control.className).toBe('zoom-container')
      expect(control.style.top).toBe('20px')
      expect(control.style.left).toBe('20px')
    })

    it('honors className and explicit offsets', () => {
      const update = Zoom.Control({ container })
      update({ className: 'custom', top: 5, left: 7 })
      const control = container.firstElementChild as HTMLElement

      expect(control.className).toBe('custom')
      expect(control.style.top).toBe('5px')
      expect(control.style.left).toBe('7px')
    })

    it('anchors to bottom / right when top / left are absent', () => {
      const update = Zoom.Control({ container })
      update({ bottom: 9, right: 11 })
      const control = container.firstElementChild as HTMLElement

      expect(control.style.bottom).toBe('9px')
      expect(control.style.right).toBe('11px')
    })

    it('wires pointerdown handlers for zoom in and zoom out', () => {
      const update = Zoom.Control({ container })
      const onZoomIn = vi.fn()
      const onZoomOut = vi.fn()
      update({ onZoomIn, onZoomOut })
      const [zoomIn, zoomOut] = Array.from(container.querySelectorAll('button'))

      pointerDown(zoomIn)
      expect(onZoomIn).toHaveBeenCalledTimes(1)
      expect(onZoomOut).not.toHaveBeenCalled()

      pointerDown(zoomOut)
      expect(onZoomOut).toHaveBeenCalledTimes(1)
    })

    it('clears handlers when reconfigured without them', () => {
      const update = Zoom.Control({ container })
      update({ onZoomIn: vi.fn() })
      update({})
      const [zoomIn] = Array.from(container.querySelectorAll('button'))
      expect(zoomIn.onpointerdown).toBeNull()
    })

    it('applies hover and focus styles', () => {
      Zoom.Control({ container })
      const [button] = Array.from(container.querySelectorAll('button'))

      button.onmouseenter?.(new MouseEvent('mouseenter'))
      expect(button.style.background).toBe(css('background', '#eee'))
      button.onmouseleave?.(new MouseEvent('mouseleave'))
      expect(button.style.background).toBe(css('background', '#fff'))
      button.onfocus?.(new FocusEvent('focus'))
      expect(button.style.boxShadow).toContain('inset')
      button.onblur?.(new FocusEvent('blur'))
      expect(button.style.boxShadow).toBe('none')
    })
  })

  describe('Download', () => {
    it('mounts a hidden control with an accessible download button', () => {
      Download.Control({ container })
      const button = container.querySelector('button')!
      expect(button.getAttribute('aria-label')).toBe('Download')
      expect((container.firstElementChild as HTMLElement).style.display).toBe('none')
    })

    it('reveals the control with default placement and class', () => {
      Download.Control({ container })({})
      const control = container.firstElementChild as HTMLElement
      expect(control.style.display).toBe('block')
      expect(control.className).toBe('download-container')
      expect(control.style.top).toBe('20px')
      expect(control.style.left).toBe('20px')
    })

    it('honors custom placement', () => {
      Download.Control({ container })({ bottom: 3, right: 4, className: 'dl' })
      const control = container.firstElementChild as HTMLElement
      expect(control.className).toBe('dl')
      expect(control.style.bottom).toBe('3px')
      expect(control.style.right).toBe('4px')
    })

    it('on click downloads the url returned by onClick through a temporary anchor', async () => {
      const onClick = vi.fn(() => Promise.resolve('blob:image-url'))
      Download.Control({ container })({ onClick, fileName: 'graph.png' })

      const clicked: HTMLAnchorElement[] = []
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        clicked.push(this)
        // while clicking, the anchor must be attached to the document
        expect(document.body.contains(this)).toBe(true)
      })

      container.querySelector('button')!.click()
      await Promise.resolve()
      await Promise.resolve()

      expect(onClick).toHaveBeenCalledTimes(1)
      expect(click).toHaveBeenCalledTimes(1)
      expect(clicked[0].getAttribute('download')).toBe('graph.png')
      expect(clicked[0].getAttribute('href')).toBe('blob:image-url')
      // and cleaned up afterwards
      expect(document.body.contains(clicked[0])).toBe(false)
      click.mockRestore()
    })

    it('defaults the download file name', async () => {
      Download.Control({ container })({ onClick: () => Promise.resolve('blob:x') })
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.getAttribute('download')).toBe('download')
      })
      container.querySelector('button')!.click()
      await Promise.resolve()
      await Promise.resolve()
      expect(click).toHaveBeenCalledTimes(1)
      click.mockRestore()
    })

    it('does not throw on click when no onClick is provided', () => {
      Download.Control({ container })({})
      expect(() => container.querySelector('button')!.click()).not.toThrow()
    })
  })

  describe('Selection', () => {
    const pointerEvent = (x: number, y: number) => ({ x, y }) as never

    const setup = (options: Selection.Options = {}) => {
      const update = Selection.Control({ container })
      const handlers = update(options)
      const toggle = container.querySelector('button')!
      return { handlers, toggle }
    }

    it('mounts a hidden control with an accessible toggle button', () => {
      Selection.Control({ container })
      const toggle = container.querySelector('button')!
      expect(toggle.getAttribute('aria-label')).toBe('Select')
      expect((container.firstElementChild as HTMLElement).style.display).toBe('none')
    })

    it('reveals the control with default placement', () => {
      setup()
      const control = container.firstElementChild as HTMLElement
      expect(control.style.display).toBe('block')
      expect(control.className).toBe('selection-container')
      expect(control.style.top).toBe('100px')
      expect(control.style.left).toBe('20px')
    })

    it('uses a move cursor and forwards pointer-down when not in select mode', () => {
      const onViewportPointerDown = vi.fn()
      const { handlers } = setup({ onViewportPointerDown })
      const event = pointerEvent(1, 2)

      handlers.onViewportPointerDown(event)
      expect(container.style.cursor).toBe('move')
      expect(onViewportPointerDown).toHaveBeenCalledWith(event)
    })

    it('forwards drag events when not in select mode', () => {
      const onViewportDrag = vi.fn()
      const onSelection = vi.fn()
      const { handlers } = setup({ onViewportDrag, onSelection })
      const event = { type: 'viewportDrag', x: 5, y: 5 } as never

      handlers.onViewportDrag(event)
      expect(onViewportDrag).toHaveBeenCalledWith(event)
      expect(onSelection).not.toHaveBeenCalled()
    })

    it('toggling select mode highlights the button', () => {
      const { toggle } = setup()
      pointerDown(toggle)
      expect(toggle.style.background).toBe(css('background', '#ccc'))
      expect(toggle.style.color).toBe(css('color', '#222'))

      pointerDown(toggle)
      expect(toggle.style.background).toBe(css('background', '#fff'))
      expect(toggle.style.color).toBe(css('color', '#666'))
    })

    it('in select mode, pointer-down starts a selection (copy cursor) and drags report a circle', () => {
      const onSelection = vi.fn()
      const onViewportDrag = vi.fn()
      const { handlers, toggle } = setup({ onSelection, onViewportDrag })

      pointerDown(toggle)
      handlers.onViewportPointerDown(pointerEvent(10, 10))
      expect(container.style.cursor).toBe('copy')

      handlers.onViewportDrag({ type: 'viewportDrag', x: 13, y: 14 } as never)
      expect(onSelection).toHaveBeenCalledWith({ type: 'selectionChange', x: 10, y: 10, radius: 5 })
      expect(onViewportDrag).not.toHaveBeenCalled()
    })

    it('in select mode, deceleration events are not treated as selection changes', () => {
      const onSelection = vi.fn()
      const onViewportDrag = vi.fn()
      const { handlers, toggle } = setup({ onSelection, onViewportDrag })

      pointerDown(toggle)
      handlers.onViewportPointerDown(pointerEvent(0, 0))
      const decelerate = { type: 'viewportDragDecelarate', dx: 1, dy: 1 } as never
      handlers.onViewportDrag(decelerate)

      expect(onSelection).not.toHaveBeenCalled()
      expect(onViewportDrag).toHaveBeenCalledWith(decelerate)
    })

    it('pointer-up resets the cursor, exits select mode and forwards the event', () => {
      const onViewportPointerUp = vi.fn()
      const { handlers, toggle } = setup({ onViewportPointerUp })

      pointerDown(toggle)
      handlers.onViewportPointerDown(pointerEvent(0, 0))
      const up = pointerEvent(3, 3)
      handlers.onViewportPointerUp(up)

      expect(container.style.cursor).toBe('auto')
      expect(toggle.style.background).toBe(css('background', '#fff'))
      expect(onViewportPointerUp).toHaveBeenCalledWith(up)

      // select mode is off again: drags are forwarded rather than reported as selections
      const onViewportDrag = vi.fn()
      const second = setup({ onViewportDrag }).handlers
      second.onViewportDrag({ type: 'viewportDrag', x: 1, y: 1 } as never)
      expect(onViewportDrag).toHaveBeenCalled()
    })

    it('turning select mode off mid-selection discards the selection start', () => {
      const onSelection = vi.fn()
      const onViewportDrag = vi.fn()
      const { handlers, toggle } = setup({ onSelection, onViewportDrag })

      pointerDown(toggle)
      handlers.onViewportPointerDown(pointerEvent(0, 0))
      pointerDown(toggle) // off
      handlers.onViewportDrag({ type: 'viewportDrag', x: 10, y: 10 } as never)

      expect(onSelection).not.toHaveBeenCalled()
      expect(onViewportDrag).toHaveBeenCalled()
    })

    it('hover styles depend on whether select mode is active', () => {
      const { toggle } = setup()
      toggle.onmouseenter?.(new MouseEvent('mouseenter'))
      expect(toggle.style.background).toBe(css('background', '#eee'))
      toggle.onmouseleave?.(new MouseEvent('mouseleave'))
      expect(toggle.style.background).toBe(css('background', '#fff'))

      pointerDown(toggle)
      toggle.onmouseenter?.(new MouseEvent('mouseenter'))
      expect(toggle.style.background).toBe(css('background', '#ccc'))
      toggle.onmouseleave?.(new MouseEvent('mouseleave'))
      expect(toggle.style.background).toBe(css('background', '#ccc'))
    })
  })
})
