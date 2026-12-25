import { describe, expect, it } from 'vitest'
import {
  containsSubgraphNode,
  createGraphIndex,
  createNodeIndex,
  findAncestor,
  graphToBFSHierarchy,
  graphToDFSHierarchy,
  graphToHierarchy,
  hierarchyToGraph
} from '../../src/layout/hierarchy/utils'
import type { Edge, Node } from '../../src/types'

const node = (id: string, subgraphNodes?: Node[]): Node => ({
  id,
  radius: 10,
  ...(subgraphNodes ? { subgraph: { nodes: subgraphNodes, edges: [] } } : {})
})
const edge = (id: string, source: string, target: string): Edge => ({ id, source, target })

describe('[Layout - Hierarchy utils]', () => {
  describe('createNodeIndex', () => {
    it('returns an empty index for no nodes', () => {
      expect(createNodeIndex([])).toEqual({})
    })

    it('indexes nodes by id, by reference', () => {
      const a = node('a')
      const index = createNodeIndex([a])
      expect(index.a).toBe(a)
    })

    it('indexes nodes nested at any subgraph depth', () => {
      const deep = node('deep')
      const index = createNodeIndex([node('a', [node('b', [deep])])])
      expect(Object.keys(index).sort()).toEqual(['a', 'b', 'deep'])
      expect(index.deep).toBe(deep)
    })

    it('merges into a provided lookup', () => {
      const lookup = { existing: node('existing') }
      const result = createNodeIndex([node('a')], lookup)
      expect(result).toBe(lookup)
      expect(Object.keys(result).sort()).toEqual(['a', 'existing'])
    })
  })

  describe('containsSubgraphNode / findAncestor', () => {
    const nodes = [node('a'), node('b', [node('c'), node('d', [node('e')])])]

    it('finds top-level nodes', () => {
      expect(containsSubgraphNode(nodes, 'a')).toBe(true)
      expect(containsSubgraphNode(nodes, 'b')).toBe(true)
    })

    it('finds deeply nested nodes', () => {
      expect(containsSubgraphNode(nodes, 'c')).toBe(true)
      expect(containsSubgraphNode(nodes, 'e')).toBe(true)
    })

    it('returns false for unknown ids and empty lists', () => {
      expect(containsSubgraphNode(nodes, 'zzz')).toBe(false)
      expect(containsSubgraphNode([], 'a')).toBe(false)
    })

    it('findAncestor returns the id itself for a top-level node', () => {
      expect(findAncestor(nodes, 'a')).toBe('a')
      expect(findAncestor(nodes, 'b')).toBe('b')
    })

    it('findAncestor returns the top-level node containing a nested node', () => {
      expect(findAncestor(nodes, 'c')).toBe('b')
      expect(findAncestor(nodes, 'e')).toBe('b')
    })

    it('findAncestor returns undefined for unknown ids', () => {
      expect(findAncestor(nodes, 'zzz')).toBeUndefined()
    })
  })

  describe('createGraphIndex', () => {
    it('is empty with no edges', () => {
      expect(createGraphIndex({ nodes: [node('a')], edges: [] })).toEqual({})
    })

    it('records each edge as a path from both endpoints', () => {
      const a = node('a')
      const b = node('b')
      const ab = edge('ab', 'a', 'b')
      const index = createGraphIndex({ nodes: [a, b], edges: [ab] })

      expect(index.a.node).toBe(a)
      expect(index.a.paths).toEqual([{ edge: ab, node: b }])
      expect(index.b.paths).toEqual([{ edge: ab, node: a }])
    })

    it('skips edges that reference unknown nodes', () => {
      const index = createGraphIndex({ nodes: [node('a')], edges: [edge('ax', 'a', 'x'), edge('xa', 'x', 'a')] })
      expect(index).toEqual({})
    })

    it('resolves edges to nodes inside subgraphs', () => {
      const index = createGraphIndex({ nodes: [node('a', [node('inner')])], edges: [edge('ai', 'a', 'inner')] })
      expect(index.a.paths[0].node.id).toBe('inner')
      expect(index.inner.paths[0].node.id).toBe('a')
    })

    it('keeps parallel edges as separate paths', () => {
      const index = createGraphIndex({ nodes: [node('a'), node('b')], edges: [edge('e1', 'a', 'b'), edge('e2', 'a', 'b')] })
      expect(index.a.paths).toHaveLength(2)
    })
  })

  describe('hierarchies', () => {
    //        a
    //      / | \
    //     b  c  d
    //     |
    //     e         (plus a cycle edge d-e)
    const nodes = ['a', 'b', 'c', 'd', 'e'].map((id) => node(id))
    const edges = [edge('ab', 'a', 'b'), edge('ac', 'a', 'c'), edge('ad', 'a', 'd'), edge('be', 'b', 'e'), edge('de', 'd', 'e')]
    const index = createGraphIndex({ nodes, edges })

    const shape = (data: { node: Node; children: unknown[] }): unknown => ({
      id: data.node.id,
      children: (data.children as { node: Node; children: unknown[] }[]).map(shape)
    })

    it('graphToBFSHierarchy assigns each node to its shallowest parent', () => {
      const root = graphToBFSHierarchy(index, 'a')
      expect(root.root).toBe(true)
      expect(root.edge).toBeNull()
      expect(shape(root)).toEqual({
        id: 'a',
        children: [
          { id: 'b', children: [{ id: 'e', children: [] }] },
          { id: 'c', children: [] },
          { id: 'd', children: [] }
        ]
      })
    })

    it('graphToBFSHierarchy attaches the connecting edge to non-root entries', () => {
      const root = graphToBFSHierarchy(index, 'a')
      expect(root.children.map((child) => child.edge?.id)).toEqual(['ab', 'ac', 'ad'])
      expect(root.children.every((child) => child.root === false)).toBe(true)
    })

    it('graphToDFSHierarchy assigns descendants depth-first', () => {
      const root = graphToDFSHierarchy(index, nodes[0], null)
      expect(root.root).toBe(true)
      expect(shape(root)).toEqual({
        id: 'a',
        children: [
          { id: 'b', children: [{ id: 'e', children: [{ id: 'd', children: [] }] }] },
          { id: 'c', children: [] }
        ]
      })
    })

    it('every node appears exactly once in either traversal', () => {
      const collect = (data: { node: Node; children: unknown[] }): string[] => [
        data.node.id,
        ...(data.children as { node: Node; children: unknown[] }[]).flatMap(collect)
      ]
      expect(collect(graphToBFSHierarchy(index, 'a')).sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
      expect(collect(graphToDFSHierarchy(index, nodes[0], null)).sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
    })

    it('graphToHierarchy defaults to BFS and honors bfs=false for DFS', () => {
      const bfsTree = graphToHierarchy(index, 'a')
      const dfsTree = graphToHierarchy(index, 'a', false)

      expect(bfsTree.height).toBe(2)
      expect(dfsTree.height).toBe(3)
      expect(bfsTree.descendants()).toHaveLength(5)
      expect(dfsTree.descendants()).toHaveLength(5)
    })

    it('does not include nodes unreachable from the root', () => {
      const withIsland = createGraphIndex({
        nodes: [...nodes, node('x'), node('y')],
        edges: [...edges, edge('xy', 'x', 'y')]
      })
      expect(
        graphToHierarchy(withIsland, 'a')
          .descendants()
          .map((n) => n.data.node.id)
          .sort()
      ).toEqual(['a', 'b', 'c', 'd', 'e'])
    })

    it('hierarchyToGraph indexes every hierarchy node by node id', () => {
      const byId = hierarchyToGraph(graphToHierarchy(index, 'a') as never)
      expect(Object.keys(byId).sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
      expect(byId.a.data.node.id).toBe('a')
    })
  })
})
