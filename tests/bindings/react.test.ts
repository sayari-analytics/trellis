import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { act } from 'react-dom/test-utils'

const { rendererInstances, MockRenderer } = vi.hoisted(() => {
  const rendererInstances: any[] = []
  class MockRenderer {
    options: any
    update = vi.fn()
    delete = vi.fn()
    constructor(options: any) {
      this.options = options
      rendererInstances.push(this)
    }
  }
  return { rendererInstances, MockRenderer }
})

vi.mock('../../src/renderers/webgl', () => ({ Renderer: MockRenderer }))

import { Button } from '../../src/bindings/react/button'
import { ButtonGroup } from '../../src/bindings/react/buttonGroup'
import { Zoom, clampZoom } from '../../src/bindings/react/zoom'
import { Trellis } from '../../src/bindings/react/renderer'
import { Selection, ChildProps, Props as SelectionProps } from '../../src/bindings/react/selection'
import type { Node } from '../../src/types'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// DOM implementations differ on whether a zero length reads back as `0` or `0px`
const ZERO = /^0(px)?$/

describe('[Bindings - react]', () => {
  let container: HTMLDivElement
  let root: Root

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(element)
    })
  }

  beforeEach(() => {
    rendererInstances.length = 0
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  describe('Button', () => {
    const button = () => container.querySelector('button')!

    it('renders a button with title, aria-label and children', () => {
      render(createElement(Button, { title: 'Hello' }, 'child'))
      expect(button().textContent).toBe('child')
      expect(button().getAttribute('title')).toBe('Hello')
      expect(button().getAttribute('aria-label')).toBe('Hello')
    })

    it('invokes onClick', () => {
      const onClick = vi.fn()
      render(createElement(Button, { onClick }))
      act(() => {
        button().click()
      })
      expect(onClick).toHaveBeenCalledTimes(1)
    })

    it('applies hover styling on mouse enter and removes it on leave', () => {
      render(createElement(Button, {}))
      const base = button().style.background

      act(() => {
        button().dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      })
      expect(button().style.background).not.toBe(base)

      act(() => {
        button().dispatchEvent(new MouseEvent('mouseout', { bubbles: true }))
      })
      expect(button().style.background).toBe(base)
    })

    it('applies focus styling on focus and removes it on blur', () => {
      render(createElement(Button, {}))
      expect(button().style.boxShadow).toBe('')

      act(() => {
        button().dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      })
      expect(button().style.boxShadow).toContain('inset')

      act(() => {
        button().dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
      })
      expect(button().style.boxShadow).toBe('')
    })

    it('styles disabled and selected states distinctly', () => {
      render(createElement(Button, { disabled: true }))
      const disabled = button().style.cssText
      render(createElement(Button, { selected: true }))
      const selected = button().style.cssText
      render(createElement(Button, {}))
      const normal = button().style.cssText

      expect(new Set([disabled, selected, normal]).size).toBe(3)
    })

    it('disabled styling wins over selected', () => {
      render(createElement(Button, { disabled: true }))
      const disabledOnly = button().style.cssText
      render(createElement(Button, { disabled: true, selected: true }))
      expect(button().style.cssText).toBe(disabledOnly)
    })

    it('squares off the joined edges of grouped buttons', () => {
      render(createElement(Button, { group: 'top' }))
      expect(button().style.marginBottom).toMatch(ZERO)
      expect(button().style.borderBottomLeftRadius).toMatch(ZERO)

      render(createElement(Button, { group: 'middle' }))
      expect(button().style.borderRadius).toMatch(ZERO)

      render(createElement(Button, { group: 'bottom' }))
      expect(button().style.borderTopLeftRadius).toMatch(ZERO)
    })
  })

  describe('ButtonGroup', () => {
    it('renders one button per child with its body and title', () => {
      render(
        createElement(ButtonGroup, {
          children: [
            { body: 'A', title: 'first' },
            { body: 'B', title: 'second' },
            { body: 'C', title: 'third' }
          ]
        })
      )
      const buttons = Array.from(container.querySelectorAll('button'))
      expect(buttons.map((b) => b.textContent)).toEqual(['A', 'B', 'C'])
      expect(buttons.map((b) => b.getAttribute('title'))).toEqual(['first', 'second', 'third'])
    })

    it('marks first as top, last as bottom, rest as middle', () => {
      render(
        createElement(ButtonGroup, {
          children: [{ body: 'A' }, { body: 'B' }, { body: 'C' }]
        })
      )
      const [top, middle, bottom] = Array.from(container.querySelectorAll('button'))
      expect(top.style.borderBottomLeftRadius).toMatch(ZERO)
      expect(top.style.borderTopLeftRadius).toBe('4px') // top keeps its rounded outer corners
      expect(middle.style.borderRadius).toMatch(ZERO)
      expect(bottom.style.borderTopLeftRadius).toMatch(ZERO)
      expect(bottom.style.borderBottomLeftRadius).toBe('4px')
    })

    it('wires per-button onClick and disabled/selected state', () => {
      const first = vi.fn()
      const second = vi.fn()
      render(
        createElement(ButtonGroup, {
          children: [
            { body: 'A', onClick: first },
            { body: 'B', onClick: second, disabled: true }
          ]
        })
      )
      const [a, b] = Array.from(container.querySelectorAll('button'))
      act(() => {
        a.click()
      })
      expect(first).toHaveBeenCalledTimes(1)
      expect(second).not.toHaveBeenCalled()
      expect(a.style.cssText).not.toBe(b.style.cssText)
    })

    it('renders nothing for an empty group', () => {
      render(createElement(ButtonGroup, { children: [] }))
      expect(container.querySelectorAll('button')).toHaveLength(0)
    })

    it('a single button is both first and last: treated as top', () => {
      render(createElement(ButtonGroup, { children: [{ body: 'only' }] }))
      const only = container.querySelector('button')!
      expect(only.style.borderBottomLeftRadius).toMatch(ZERO)
    })
  })

  describe('Zoom', () => {
    it('renders zoom in and zoom out buttons wired to the callbacks', () => {
      const onZoomIn = vi.fn()
      const onZoomOut = vi.fn()
      render(createElement(Zoom, { onZoomIn, onZoomOut }))
      const [zoomIn, zoomOut] = Array.from(container.querySelectorAll('button'))

      expect(zoomIn.getAttribute('title')).toBe('Zoom In')
      expect(zoomOut.getAttribute('title')).toBe('Zoom Out')

      act(() => {
        zoomIn.click()
      })
      expect(onZoomIn).toHaveBeenCalledTimes(1)
      expect(onZoomOut).not.toHaveBeenCalled()

      act(() => {
        zoomOut.click()
      })
      expect(onZoomOut).toHaveBeenCalledTimes(1)
    })

    it('renders without callbacks', () => {
      render(createElement(Zoom, {}))
      expect(() =>
        act(() => {
          container.querySelectorAll('button').forEach((b) => b.click())
        })
      ).not.toThrow()
    })

    it('clampZoom bounds the zoom level', () => {
      expect(clampZoom(0.1, 5, 2)).toBe(2)
      expect(clampZoom(0.1, 5, 0)).toBe(0.1)
      expect(clampZoom(0.1, 5, 50)).toBe(5)
    })
  })

  describe('Trellis (renderer binding)', () => {
    const nodes: Node[] = [{ id: 'a', radius: 10 }]

    it('renders a container div and creates the WebGL renderer into it on mount', () => {
      render(createElement(Trellis, { nodes, edges: [], width: 300, height: 200, debug: true }))

      expect(container.querySelector('div')).not.toBeNull()
      expect(rendererInstances).toHaveLength(1)
      const renderer = rendererInstances[0]
      expect(renderer.options.container).toBe(container.firstElementChild)
      expect(renderer.options).toMatchObject({ debug: true, width: 300, height: 200 })
    })

    it('performs an initial update with nodes, edges, annotations and the remaining props as options', () => {
      const annotations = [{ type: 'circle', id: 'c', x: 0, y: 0, radius: 5, style: { color: '#000' } }] as never
      render(createElement(Trellis, { nodes, edges: [], annotations, width: 300, height: 200, zoom: 2 } as never))

      expect(rendererInstances[0].update).toHaveBeenCalledTimes(1)
      const arg = rendererInstances[0].update.mock.calls[0][0]
      expect(arg.nodes).toBe(nodes)
      expect(arg.edges).toEqual([])
      expect(arg.annotations).toBe(annotations)
      expect(arg.options).toMatchObject({ width: 300, height: 200, zoom: 2 })
      expect(arg.options).not.toHaveProperty('nodes')
      expect(arg.options).not.toHaveProperty('debug')
    })

    it('pushes updates to the same renderer instance when props change', () => {
      render(createElement(Trellis, { nodes, edges: [], width: 300, height: 200 }))
      const next: Node[] = [...nodes, { id: 'b', radius: 5 }]
      render(createElement(Trellis, { nodes: next, edges: [], width: 300, height: 200 }))

      expect(rendererInstances).toHaveLength(1)
      const calls = rendererInstances[0].update.mock.calls
      expect(calls[calls.length - 1][0].nodes).toBe(next)
    })

    it('deletes the renderer on unmount', () => {
      render(createElement(Trellis, { nodes, edges: [], width: 300, height: 200 }))
      const renderer = rendererInstances[0]
      act(() => root.unmount())

      expect(renderer.delete).toHaveBeenCalledTimes(1)
      root = createRoot(container) // so afterEach can unmount cleanly
    })
  })

  describe('Selection', () => {
    const nodes: Node[] = [
      { id: 'inside', radius: 5, x: 5, y: 5 },
      { id: 'outside', radius: 5, x: 100, y: 100 },
      { id: 'unplaced', radius: 5 }
    ]

    let child: ChildProps

    const mount = (props: Partial<SelectionProps<Node>> = {}) =>
      render(
        createElement(Selection<Node>, {
          nodes,
          children: (childProps: ChildProps) => {
            child = childProps
            return null as never
          },
          ...props
        })
      )

    const press = (type: 'keydown' | 'keyup', init: KeyboardEventInit = {}) =>
      act(() => {
        document.body.dispatchEvent(new KeyboardEvent(type, { bubbles: true, ...init }))
      })

    it('starts with selection mode off and no annotation', () => {
      mount()
      expect(child.select).toBe(false)
      expect(child.annotation).toBeUndefined()
      expect(child.cursor).toBeUndefined()
    })

    it('toggleSelect flips select mode', () => {
      mount()
      act(() => child.toggleSelect())
      expect(child.select).toBe(true)
      act(() => child.toggleSelect())
      expect(child.select).toBe(false)
    })

    it('enables selection while a key is held (enableOnShift defaults on) and disables on keyup', () => {
      mount()
      press('keydown', { shiftKey: true })
      expect(child.select).toBe(true)
      press('keyup')
      expect(child.select).toBe(false)
    })

    it('does not enable selection on key press when enableOnShift is false', () => {
      mount({ enableOnShift: false })
      press('keydown', { shiftKey: true })
      expect(child.select).toBe(false)
    })

    it('removes its document listeners on unmount', () => {
      const add = vi.spyOn(document.body, 'addEventListener')
      const remove = vi.spyOn(document.body, 'removeEventListener')
      mount()
      act(() => root.unmount())
      expect(remove.mock.calls.map((c) => c[0]).sort()).toEqual(add.mock.calls.map((c) => c[0]).sort())
      root = createRoot(container)
      add.mockRestore()
      remove.mockRestore()
    })

    it('forwards drag start / drag / drag end to the parent when not selecting', () => {
      const onViewportDragStart = vi.fn()
      const onViewportDrag = vi.fn()
      const onViewportDragEnd = vi.fn()
      mount({ onViewportDragStart, onViewportDrag, onViewportDragEnd })

      const event = { type: 'viewportDrag', x: 1, y: 1 } as never
      act(() => child.onViewportDragStart(event))
      act(() => child.onViewportDrag(event))
      act(() => child.onViewportDragEnd(event))

      expect(onViewportDragStart).toHaveBeenCalledWith(event)
      expect(onViewportDrag).toHaveBeenCalledWith(event)
      expect(onViewportDragEnd).toHaveBeenCalledWith(event)
      expect(child.annotation).toBeUndefined()
    })

    describe('rectangle selection (default)', () => {
      it('starts an empty rectangle annotation at the drag start with a copy cursor', () => {
        mount()
        act(() => child.toggleSelect())
        act(() => child.onViewportDragStart({ type: 'viewportDragStart', x: 0, y: 0 } as never))

        expect(child.cursor).toBe('copy')
        expect(child.annotation).toMatchObject({ type: 'rectangle', id: 'selection', x: 0, y: 0, width: 0, height: 0 })
      })

      it('grows the rectangle on drag and reports the nodes strictly inside it', () => {
        const onSelection = vi.fn()
        mount({ onSelection })
        act(() => child.toggleSelect())
        act(() => child.onViewportDragStart({ x: 0, y: 0 } as never))
        act(() => child.onViewportDrag({ type: 'viewportDrag', x: 10, y: 10 } as never))

        expect(child.annotation).toMatchObject({ type: 'rectangle', width: 10, height: 10 })
        expect(onSelection).toHaveBeenCalledTimes(1)
        const event = onSelection.mock.calls[0][0]
        expect(event.type).toBe('selectionChange')
        expect([...event.selection]).toEqual(['inside'])
      })

      it('supports dragging up and to the left (negative width/height)', () => {
        const onSelection = vi.fn()
        mount({ onSelection, nodes: [{ id: 'n', radius: 1, x: -5, y: -5 }] })
        act(() => child.toggleSelect())
        act(() => child.onViewportDragStart({ x: 0, y: 0 } as never))
        act(() => child.onViewportDrag({ type: 'viewportDrag', x: -10, y: -10 } as never))

        expect(child.annotation).toMatchObject({ width: -10, height: -10 })
        expect([...onSelection.mock.calls[0][0].selection]).toEqual(['n'])
      })

      it('only fires onSelection when the selected set actually changes', () => {
        const onSelection = vi.fn()
        mount({ onSelection })
        act(() => child.toggleSelect())
        act(() => child.onViewportDragStart({ x: 0, y: 0 } as never))
        act(() => child.onViewportDrag({ type: 'viewportDrag', x: 10, y: 10 } as never))
        act(() => child.onViewportDrag({ type: 'viewportDrag', x: 11, y: 11 } as never))
        expect(onSelection).toHaveBeenCalledTimes(1)

        act(() => child.onViewportDrag({ type: 'viewportDrag', x: 200, y: 200 } as never))
        expect(onSelection).toHaveBeenCalledTimes(2)
        expect(new Set(onSelection.mock.calls[1][0].selection)).toEqual(new Set(['inside', 'outside']))
      })

      it('ignores deceleration events while selecting, passing them to the parent', () => {
        const onSelection = vi.fn()
        const onViewportDrag = vi.fn()
        mount({ onSelection, onViewportDrag })
        act(() => child.toggleSelect())
        act(() => child.onViewportDragStart({ x: 0, y: 0 } as never))

        const decel = { type: 'viewportDragDecelarate', dx: 1, dy: 1 } as never
        act(() => child.onViewportDrag(decel))
        expect(onSelection).not.toHaveBeenCalled()
        expect(onViewportDrag).toHaveBeenCalledWith(decel)
      })

      it('reports the modifier keys held during the selection', () => {
        const onSelection = vi.fn()
        mount({ onSelection })
        press('keydown', { shiftKey: true, altKey: true })
        act(() => child.onViewportDragStart({ x: 0, y: 0 } as never))
        act(() => child.onViewportDrag({ type: 'viewportDrag', x: 10, y: 10 } as never))

        expect(onSelection.mock.calls[0][0]).toMatchObject({ shiftKey: true, altKey: true, ctrlKey: false, metaKey: false })
      })

      it('uses default and custom annotation styling', () => {
        mount()
        act(() => child.toggleSelect())
        act(() => child.onViewportDragStart({ x: 0, y: 0 } as never))
        expect((child.annotation as any).style).toEqual({ color: '#eee', stroke: [{ color: '#ccc', width: 2 }] })

        mount({ color: '#f00', strokeColor: '#0f0', strokeWidth: 4 })
        expect((child.annotation as any).style).toEqual({ color: '#f00', stroke: [{ color: '#0f0', width: 4 }] })
      })
    })

    describe('circle selection', () => {
      it('starts a zero-radius circle and selects nodes within the dragged radius (inclusive)', () => {
        const onSelection = vi.fn()
        mount({
          shape: 'circle',
          onSelection,
          nodes: [
            { id: 'on-edge', radius: 1, x: 3, y: 4 },
            { id: 'far', radius: 1, x: 30, y: 40 }
          ]
        })
        act(() => child.toggleSelect())
        act(() => child.onViewportDragStart({ x: 0, y: 0 } as never))
        expect(child.annotation).toMatchObject({ type: 'circle', x: 0, y: 0, radius: 0 })

        act(() => child.onViewportDrag({ type: 'viewportDrag', x: 3, y: 4 } as never))
        expect(child.annotation).toMatchObject({ type: 'circle', radius: 5 })
        expect([...onSelection.mock.calls[0][0].selection]).toEqual(['on-edge'])
      })
    })

    describe('drag end', () => {
      it('leaves selection mode, clears the annotation and forwards the event', () => {
        const onViewportDragEnd = vi.fn()
        mount({ onViewportDragEnd })
        act(() => child.toggleSelect())
        act(() => child.onViewportDragStart({ x: 0, y: 0 } as never))
        expect(child.annotation).toBeDefined()

        const event = { type: 'viewportDrag', x: 0, y: 0 } as never
        act(() => child.onViewportDragEnd(event))
        expect(child.select).toBe(false)
        expect(child.annotation).toBeUndefined()
        expect(onViewportDragEnd).toHaveBeenCalledWith(event)
      })

      it('stays in selection mode when shift is still held', () => {
        mount()
        press('keydown', { shiftKey: true })
        act(() => child.onViewportDragStart({ x: 0, y: 0 } as never))
        act(() => child.onViewportDragEnd({ type: 'viewportDrag', x: 0, y: 0 } as never))
        expect(child.select).toBe(true)
      })

      it('a fresh drag after drag end re-reports selection (previous selection was reset)', () => {
        const onSelection = vi.fn()
        mount({ onSelection })
        act(() => child.toggleSelect())
        act(() => child.onViewportDragStart({ x: 0, y: 0 } as never))
        act(() => child.onViewportDrag({ type: 'viewportDrag', x: 10, y: 10 } as never))
        act(() => child.onViewportDragEnd({ type: 'viewportDrag', x: 10, y: 10 } as never))

        act(() => child.toggleSelect())
        act(() => child.onViewportDragStart({ x: 0, y: 0 } as never))
        act(() => child.onViewportDrag({ type: 'viewportDrag', x: 10, y: 10 } as never))
        expect(onSelection).toHaveBeenCalledTimes(2)
      })
    })
  })
})
