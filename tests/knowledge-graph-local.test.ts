import { describe, expect, it } from 'vitest'
import { KG_STANDALONE_SCOPE_ID, type KgEdge, type KgNode } from '../src/shared/knowledge-graph'
import {
  mergeLocalGraph,
  removeLocalEdge,
  removeLocalNode,
  upsertLocalEdge,
  upsertLocalNode
} from '../src/renderer/src/features/knowledge-graph/local-graph'

const NODE_A = '11111111-1111-4111-8111-111111111111'
const NODE_B = '22222222-2222-4222-8222-222222222222'
const EDGE_E1 = '33333333-3333-4333-8333-333333333333'
const EDGE_E2 = '44444444-4444-4444-8444-444444444444'
const MISSING = '99999999-9999-4999-8999-999999999999'

function node(id: string, name: string, overrides: Partial<KgNode> = {}): KgNode {
  return {
    id,
    projectId: KG_STANDALONE_SCOPE_ID,
    type: 'character',
    name,
    description: '',
    sourceId: '',
    createdAt: 't0',
    updatedAt: 't0',
    ...overrides
  }
}

function edge(id: string, sourceId: string, targetId: string, relation = '关联'): KgEdge {
  return {
    id,
    projectId: KG_STANDALONE_SCOPE_ID,
    sourceId,
    targetId,
    relation,
    description: '',
    createdAt: 't0'
  }
}

/** 可预测且符合 uuid 约束的 id 序列，便于断言 */
function idSequence(): () => string {
  let next = 0
  return () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`
}

const FIRST_ID = '00000000-0000-4000-8000-000000000001'

describe('upsertLocalNode', () => {
  it('新建节点时补齐项目标识与来源 id', () => {
    const { graph, node: created } = upsertLocalNode(
      { nodes: [], edges: [] },
      { type: 'character', name: '林风', description: '主角' },
      idSequence()
    )
    expect(created).toMatchObject({
      id: FIRST_ID,
      projectId: KG_STANDALONE_SCOPE_ID,
      name: '林风',
      sourceId: ''
    })
    expect(graph.nodes).toEqual([created])
  })

  it('更新节点时保留创建时间与来源 id', () => {
    const existing = node(NODE_A, '林风', { sourceId: 'character-1' })
    const { graph, node: updated } = upsertLocalNode(
      { nodes: [existing], edges: [] },
      { id: NODE_A, type: 'location', name: '青云宗', description: '宗门' },
      idSequence()
    )
    expect(updated).toMatchObject({
      id: NODE_A,
      type: 'location',
      name: '青云宗',
      sourceId: 'character-1',
      createdAt: 't0'
    })
    expect(graph.nodes[0]).toEqual(updated)
  })

  it('更新不存在的节点时抛错', () => {
    expect(() =>
      upsertLocalNode(
        { nodes: [], edges: [] },
        { id: MISSING, type: 'character', name: '林风', description: '' },
        idSequence()
      )
    ).toThrow('节点不存在')
  })
})

describe('upsertLocalEdge', () => {
  it('新建关系时校验两端节点并生成内存 id', () => {
    const graph = { nodes: [node(NODE_A, '林风'), node(NODE_B, '玄机子')], edges: [] }
    const { graph: next, edge: created } = upsertLocalEdge(
      graph,
      { sourceId: NODE_A, targetId: NODE_B, relation: '师徒', description: '' },
      idSequence()
    )
    expect(created).toMatchObject({
      id: FIRST_ID,
      projectId: KG_STANDALONE_SCOPE_ID,
      sourceId: NODE_A,
      targetId: NODE_B,
      relation: '师徒'
    })
    expect(next.edges).toEqual([created])
  })

  it('两端节点缺失或自环时抛错', () => {
    const graph = { nodes: [node(NODE_A, '林风')], edges: [] }
    expect(() =>
      upsertLocalEdge(
        graph,
        { sourceId: NODE_A, targetId: MISSING, relation: '师徒', description: '' },
        idSequence()
      )
    ).toThrow('关系两端的节点必须存在')
    expect(() =>
      upsertLocalEdge(
        graph,
        { sourceId: NODE_A, targetId: NODE_A, relation: '师徒', description: '' },
        idSequence()
      )
    ).toThrow()
  })
})

describe('removeLocalNode / removeLocalEdge', () => {
  const graph = {
    nodes: [node(NODE_A, '林风'), node(NODE_B, '玄机子')],
    edges: [edge(EDGE_E1, NODE_A, NODE_B), edge(EDGE_E2, NODE_B, NODE_A, '敌对')]
  }

  it('删除节点时级联删除相连关系', () => {
    const next = removeLocalNode(graph, NODE_A)
    expect(next.nodes.map((item) => item.id)).toEqual([NODE_B])
    expect(next.edges).toEqual([])
  })

  it('删除单条关系不影响节点', () => {
    const next = removeLocalEdge(graph, EDGE_E1)
    expect(next.edges.map((item) => item.id)).toEqual([EDGE_E2])
    expect(next.nodes).toHaveLength(2)
  })
})

describe('mergeLocalGraph', () => {
  it('按名称复用已有节点、补全空描述，并跳过重复关系', () => {
    const existing = { nodes: [node(NODE_A, '林风')], edges: [] }
    const draft = {
      nodes: [
        { key: 'file-1', type: 'character' as const, name: '林 风', description: '主角' },
        { key: 'file-2', type: 'character' as const, name: '玄机子', description: '' }
      ],
      edges: [{ source: 'file-1', target: 'file-2', relation: '师徒', description: '' }]
    }
    const createId = idSequence()
    const { graph, summary } = mergeLocalGraph(existing, draft, createId)

    expect(summary).toEqual({
      addedNodeIds: [FIRST_ID],
      addedEdgeCount: 1,
      updatedNodeCount: 1
    })
    expect(graph.nodes.find((item) => item.id === NODE_A)?.description).toBe('主角')
    expect(graph.nodes.find((item) => item.id === FIRST_ID)?.name).toBe('玄机子')
    expect(graph.edges).toEqual([
      expect.objectContaining({ sourceId: NODE_A, targetId: FIRST_ID, relation: '师徒' })
    ])

    // 再次导入同一份文件：不重复建节点与关系
    const again = mergeLocalGraph(graph, draft, createId)
    expect(again.summary.addedNodeIds).toEqual([])
    expect(again.summary.addedEdgeCount).toBe(0)
    expect(again.graph.edges).toHaveLength(1)
  })
})
