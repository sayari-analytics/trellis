import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  HALF_PI,
  RADIANS_PER_DEGREE,
  THREE_HALF_PI,
  TWO_PI,
  length,
  logUnknownEdgeError,
  midPoint,
  movePoint
} from '../../src/renderers/webgl/utils'
import * as constants from '../../src/utils/constants'

describe('[Renderer - webgl utils]', () => {
  describe('constants', () => {
    it('derives angle constants from π', () => {
      expect(HALF_PI).toBeCloseTo(Math.PI / 2)
      expect(TWO_PI).toBeCloseTo(Math.PI * 2)
      expect(THREE_HALF_PI).toBeCloseTo((Math.PI * 3) / 2)
      expect(RADIANS_PER_DEGREE * 180).toBeCloseTo(Math.PI)
    })
  })

  describe('movePoint', () => {
    it('moves along the angle by the distance', () => {
      const [x, y] = movePoint(0, 0, 0, 10)
      expect(x).toBeCloseTo(10)
      expect(y).toBeCloseTo(0)

      const [x2, y2] = movePoint(5, 5, HALF_PI, 3)
      expect(x2).toBeCloseTo(5)
      expect(y2).toBeCloseTo(8)
    })

    it('supports negative distance (move backwards)', () => {
      const [x, y] = movePoint(0, 0, 0, -10)
      expect(x).toBeCloseTo(-10)
      expect(y).toBeCloseTo(0)
    })

    it('a zero distance returns the origin point', () => {
      expect(movePoint(3, 4, 1.23, 0)).toEqual([3, 4])
    })
  })

  describe('midPoint', () => {
    it('returns the point halfway between', () => {
      expect(midPoint(0, 0, 10, 20)).toEqual([5, 10])
      expect(midPoint(-10, -10, 10, 10)).toEqual([0, 0])
    })

    it('is symmetric', () => {
      expect(midPoint(1, 2, 7, 9)).toEqual(midPoint(7, 9, 1, 2))
    })
  })

  describe('length', () => {
    it('computes euclidean length', () => {
      expect(length(0, 0, 3, 4)).toBe(5)
      expect(length(1, 1, 1, 1)).toBe(0)
    })
  })

  describe('logUnknownEdgeError', () => {
    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    const node = { id: 'a', radius: 1 }

    it('logs once when both endpoints are unknown', () => {
      logUnknownEdgeError(undefined, undefined)
      expect(console.error).toHaveBeenCalledTimes(1)
      expect(vi.mocked(console.error).mock.calls[0][0]).toContain('between unknown nodes')
    })

    it('logs when only the source is unknown', () => {
      logUnknownEdgeError(undefined, node)
      expect(console.error).toHaveBeenCalledTimes(1)
      expect(vi.mocked(console.error).mock.calls[0][0]).toContain('from unknown node')
    })

    it('logs when only the target is unknown', () => {
      logUnknownEdgeError(node, undefined)
      expect(console.error).toHaveBeenCalledTimes(1)
      expect(vi.mocked(console.error).mock.calls[0][0]).toContain('to unknown node')
    })

    it('stays silent when both endpoints exist', () => {
      logUnknownEdgeError(node, node)
      expect(console.error).not.toHaveBeenCalled()
    })
  })
})

describe('[Utils - constants]', () => {
  it('orders zoom thresholds so progressively more detail appears as you zoom in', () => {
    expect(constants.MIN_EDGES_ZOOM).toBeLessThan(constants.MIN_INTERACTION_ZOOM)
    expect(constants.MIN_INTERACTION_ZOOM).toBeLessThan(constants.MIN_LABEL_ZOOM)
    expect(constants.MIN_LABEL_ZOOM).toBeLessThanOrEqual(constants.MIN_NODE_STROKE_ZOOM)
    expect(constants.MIN_NODE_STROKE_ZOOM).toBe(constants.MIN_NODE_ICON_ZOOM)
    expect(constants.MIN_TEXTURE_ZOOM).toBeGreaterThan(constants.MIN_NODE_ICON_ZOOM)
  })

  it('exposes sensible default styles', () => {
    expect(constants.DEFAULT_OPACITY).toBe(1)
    expect(constants.DEFAULT_RESOLUTION).toBeGreaterThan(0)
    expect(constants.COLORS).toEqual({ BLACK: '#000000', WHITE: '#FFFFFF' })
    expect(constants.DEFAULT_TEXT_STYLE.color).toBe(constants.COLORS.BLACK)
    expect(constants.DEFAULT_TEXT_STYLE.stroke.color).toBe(constants.COLORS.WHITE)
    expect(constants.DEFAULT_HIGHLIGHT_STYLE.color).toBe(constants.COLORS.WHITE)
    expect(constants.DEFAULT_HIGHLIGHT_STYLE.padding).toHaveLength(2)
    expect(constants.DEFAULT_LABEL_STYLE.defaultTextStyle).toEqual({ position: 'bottom', align: 'center' })
  })

  it('recognizes the generic CSS font families', () => {
    for (const family of ['serif', 'sans-serif', 'monospace', 'cursive']) {
      expect(constants.GENERIC_FONT_FAMILIES.has(family)).toBe(true)
    }
    expect(constants.GENERIC_FONT_FAMILIES.has('Helvetica')).toBe(false)
  })
})
