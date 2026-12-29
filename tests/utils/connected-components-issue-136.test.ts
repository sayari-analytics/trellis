import { describe, expect, it } from 'vitest'
import { connectedComponents } from '../../src/utils/api'
import type { Edge, Node } from '../../src/types'

const node = (id: string): Node => ({ id, radius: 10 })
const edge = (id: string, source: string, target: string): Edge => ({ id, source, target })
const ids = (items: { id: string }[]) => items.map((item) => item.id).sort()

describe('connectedComponents with node ids that collide with Object.prototype keys (#136)', () => {
  it('groups nodes whose ids are "constructor" and "toString"', () => {
    const result = connectedComponents({
      nodes: [node('constructor'), node('toString')],
      edges: [edge('e', 'constructor', 'toString')]
    })
    expect(result).toHaveLength(1)
    expect(ids(result[0].nodes)).toEqual(['constructor', 'toString'])
    expect(ids(result[0].edges)).toEqual(['e'])
  })

  it('keeps separate components apart when ids collide with prototype keys', () => {
    const result = connectedComponents({
      nodes: [node('constructor'), node('hasOwnProperty'), node('valueOf'), node('a')],
      edges: [edge('e1', 'constructor', 'hasOwnProperty'), edge('e2', 'valueOf', 'a')]
    })
    expect(result).toHaveLength(2)
    const groups = result.map((c) => ids(c.nodes).join(',')).sort()
    expect(groups).toEqual(['a,valueOf', 'constructor,hasOwnProperty'])
  })

  it('includes a node whose id is "__proto__"', () => {
    const result = connectedComponents({
      nodes: [node('__proto__'), node('a'), node('b')],
      edges: [edge('e1', '__proto__', 'a')]
    })
    expect(result).toHaveLength(2)
    const groups = result.map((c) => ids(c.nodes).join(',')).sort()
    expect(groups).toEqual(['__proto__,a', 'b'])
  })
})
