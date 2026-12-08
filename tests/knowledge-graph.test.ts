import { describe, expect, it } from 'vitest'
import { kgFileSchema, saveKgEdgeSchema, type KgEdge, type KgNode } from '../src/shared/knowledge-graph'
import {
  collectNeighborhood,
  countDegrees,
  fileToGraphDraft,
  normalizeKgName,
  planGraphMerge,
  toKnowledgeGraphFile
} from '../src/shared/knowledge-graph-ops'
import { parseAiGraphDraft } from '../src/main/prompts/knowledge-graph'
import { computeVisibleIds } from '../src/renderer/src/features/knowledge-graph/graph-visibility'
import { computeEmphasis } from '../src/renderer/src/features/knowledge-graph/engine/emphasis'
import { ForceLayout } from '../src/renderer/src/features/knowledge-graph/engine/force-layout'

const PROJECT_ID = 'p1'

function node(id: string, name: string, overrides: Partial<KgNode> = {}): KgNode {
  return {
    id,
    projectId: PROJECT_ID,
    type: 'character',
    name,
    description: '',
    sourceId: '',
    createdAt: '',
    updatedAt: '',
    ...overrides
  }
}

function edge(id: string, sourceId: string, targetId: string, relation = '关联'): KgEdge {
  return { id, projectId: PROJECT_ID, sourceId, targetId, relation, description: '', createdAt: '' }
}

/** 可预测的 id 序列，便于断言 */
function idSequence(): () => string {
  let next = 0
  return () => `new-${++next}`
}

describe('planGraphMerge', () => {
  it('按归一化名称复用已有节点，只新建缺失节点与关系', () => {
    const existing = { nodes: [node('a', '林风')], edges: [] }
    const plan = planGraphMerge(
      existing,
      {
        nodes: [
          { key: '林 风', type: 'character', name: '林 风', description: '' },
          { key: '玄机子', type: 'character', name: '玄机子', description: '隐世高人' }
        ],
        edges: [{ source: '林 风', target: '玄机子', relation: '师徒', description: '' }]
      },
      idSequence()
    )
    expect(plan.createNodes.map((item) => item.name)).toEqual(['玄机子'])
    expect(plan.createEdges).toEqual([
      { sourceId: 'a', targetId: 'new-1', relation: '师徒', description: '' }
    ])
  })

  it('已有节点描述为空时回填，有内容时不覆盖', () => {
    const existing = {
      nodes: [node('a', '林风'), node('b', '青云宗', { type: 'faction', description: '原有描述' })],
      edges: []
    }
    const plan = planGraphMerge(
      existing,
      {
        nodes: [
          { key: '林风', type: 'character', name: '林风', description: '少年剑客' },
          { key: '青云宗', type: 'faction', name: '青云宗', description: '新描述' }
        ],
        edges: []
      },
      idSequence()
    )
    expect(plan.updateNodes).toEqual([{ id: 'a', description: '少年剑客' }])
    expect(plan.createNodes).toHaveLength(0)
  })

  it('优先按来源 id 匹配：角色改名后再次同步不会重复建节点', () => {
    const existing = { nodes: [node('a', '旧名', { sourceId: 'char-1' })], edges: [] }
    const plan = planGraphMerge(
      existing,
      { nodes: [{ key: 'char-1', sourceId: 'char-1', type: 'character', name: '新名', description: '' }], edges: [] },
      idSequence()
    )
    expect(plan.createNodes).toHaveLength(0)
  })

  it('丢弃自环、无法解析端点与重复关系', () => {
    const existing = {
      nodes: [node('a', '甲'), node('b', '乙')],
      edges: [edge('e1', 'a', 'b', '敌对')]
    }
    const plan = planGraphMerge(
      existing,
      {
        nodes: [],
        edges: [
          { source: '甲', target: '乙', relation: '敌对', description: '' },
          { source: '甲', target: '甲', relation: '自省', description: '' },
          { source: '甲', target: '不存在', relation: '认识', description: '' },
          { source: '乙', target: '甲', relation: '敌对', description: '' },
          { source: '乙', target: '甲', relation: '敌对', description: '' }
        ]
      },
      idSequence()
    )
    expect(plan.createEdges).toEqual([
      { sourceId: 'b', targetId: 'a', relation: '敌对', description: '' }
    ])
  })

  it('草稿内同名节点只建一次', () => {
    const plan = planGraphMerge(
      { nodes: [], edges: [] },
      {
        nodes: [
          { key: 'x1', type: 'item', name: '断剑', description: '' },
          { key: 'x2', type: 'item', name: '断剑', description: '剑身有裂痕' }
        ],
        edges: []
      },
      idSequence()
    )
    expect(plan.createNodes).toEqual([
      { id: 'new-1', type: 'item', name: '断剑', description: '剑身有裂痕', sourceId: '' }
    ])
    expect(plan.updateNodes).toHaveLength(0)
  })
})

describe('图谱结构运算', () => {
  const edges = [edge('1', 'a', 'b'), edge('2', 'b', 'c'), edge('3', 'c', 'd'), edge('4', 'x', 'y')]

  it('collectNeighborhood 按跳数无向扩展', () => {
    expect([...collectNeighborhood(edges, 'b', 1)].sort()).toEqual(['a', 'b', 'c'])
    expect([...collectNeighborhood(edges, 'a', 2)].sort()).toEqual(['a', 'b', 'c'])
    expect([...collectNeighborhood(edges, 'a', 3)].sort()).toEqual(['a', 'b', 'c', 'd'])
    expect([...collectNeighborhood(edges, 'lonely', 2)]).toEqual(['lonely'])
  })

  it('countDegrees 统计每个节点的关系数', () => {
    const degrees = countDegrees(edges)
    expect(degrees.get('b')).toBe(2)
    expect(degrees.get('a')).toBe(1)
  })

  it('normalizeKgName 忽略空白与大小写', () => {
    expect(normalizeKgName(' Lin  Feng ')).toBe('linfeng')
  })
})

describe('导入导出文件', () => {
  it('导出后可通过 schema 校验，并能还原为等价草稿', () => {
    const graph = {
      nodes: [node('a', '林风'), node('b', '青云宗', { type: 'faction' })],
      edges: [edge('e1', 'a', 'b', '隶属'), edge('dangling', 'a', 'missing', '悬空')]
    }
    const file = toKnowledgeGraphFile(graph, { projectName: '誓劫', exportedAt: '2026-12-08' })
    expect(kgFileSchema.parse(JSON.parse(JSON.stringify(file)))).toEqual(file)
    expect(file.edges).toHaveLength(1)

    const plan = planGraphMerge({ nodes: [], edges: [] }, fileToGraphDraft(file), idSequence())
    expect(plan.createNodes.map((item) => item.name)).toEqual(['林风', '青云宗'])
    expect(plan.createEdges).toEqual([
      { sourceId: 'new-1', targetId: 'new-2', relation: '隶属', description: '' }
    ])
  })

  it('拒绝格式标识不符的文件', () => {
    expect(kgFileSchema.safeParse({ format: 'other', version: 1, nodes: [], edges: [] }).success).toBe(false)
  })

  it('关系两端不能是同一节点', () => {
    const id = '00000000-0000-4000-8000-000000000001'
    const result = saveKgEdgeSchema.safeParse({
      projectId: id,
      sourceId: id,
      targetId: id,
      relation: '自指'
    })
    expect(result.success).toBe(false)
  })
})

describe('parseAiGraphDraft', () => {
  it('容忍代码块包裹、未知类型回退为设定、丢弃不完整条目', () => {
    const text = `好的：\n\`\`\`json
{"nodes":[{"name":"林风","type":"character","description":"主角"},{"name":"天机","type":"weird"},{"type":"item"}],
 "edges":[{"source":"林风","target":"天机","relation":"追寻"},{"source":"林风"}]}
\`\`\``
    const draft = parseAiGraphDraft(text)
    expect(draft.nodes).toEqual([
      { key: '林风', name: '林风', type: 'character', description: '主角' },
      { key: '天机', name: '天机', type: 'concept', description: '' }
    ])
    expect(draft.edges).toEqual([{ source: '林风', target: '天机', relation: '追寻', description: '' }])
  })

  it('没有任何可用内容时抛出可读错误', () => {
    expect(() => parseAiGraphDraft('{"nodes":[],"edges":[]}')).toThrow('模型没有给出可用的图谱内容')
  })
})

describe('可见性与强调', () => {
  const graph = {
    nodes: [
      node('a', '甲'),
      node('b', '乙', { type: 'location' }),
      node('c', '丙'),
      node('d', '丁')
    ],
    edges: [edge('1', 'a', 'b'), edge('2', 'b', 'c'), edge('3', 'c', 'd')]
  }

  it('无筛选无探索时返回 null（全部可见）', () => {
    expect(computeVisibleIds(graph, [], null)).toBeNull()
  })

  it('被筛掉的类型不充当探索中转', () => {
    const visible = computeVisibleIds(graph, ['location'], { rootId: 'a', depth: 3 })
    expect([...(visible ?? [])]).toEqual(['a'])
  })

  it('焦点节点与一跳邻居高亮，其余变暗，不可见的隐藏', () => {
    const emphasis = computeEmphasis({
      edges: graph.edges,
      visibleIds: new Set(['a', 'b', 'c']),
      focusId: 'b'
    })
    expect(['a', 'b', 'c', 'd'].map(emphasis.node)).toEqual(['active', 'active', 'active', 'hidden'])
    expect(emphasis.edge(graph.edges[0])).toBe('active')
    expect(emphasis.edge(graph.edges[2])).toBe('hidden')

    const focusA = computeEmphasis({ edges: graph.edges, visibleIds: null, focusId: 'a' })
    expect(focusA.node('c')).toBe('dim')
    expect(focusA.edge(graph.edges[1])).toBe('dim')
  })
})

describe('ForceLayout', () => {
  const ids = ['a', 'b', 'c', 'd']
  const links: [string, string][] = [
    ['a', 'b'],
    ['b', 'c']
  ]

  it('同一拓扑的初始布局是确定的', () => {
    const first = new ForceLayout()
    const second = new ForceLayout()
    first.setGraph(ids, links)
    second.setGraph(ids, links)
    expect(first.position('c')).toEqual(second.position('c'))
  })

  it('有限步内收敛，且相连节点比孤立节点更近', () => {
    const layout = new ForceLayout()
    layout.setGraph(ids, links)
    let steps = 0
    while (layout.tick()) steps++
    expect(layout.isSettled).toBe(true)
    expect(steps).toBeLessThan(400)

    const distance = (from: string, to: string): number => {
      const start = layout.position(from)!
      const end = layout.position(to)!
      return Math.hypot(start.x - end.x, start.y - end.y, start.z - end.z)
    }
    expect(distance('a', 'b')).toBeLessThan(distance('a', 'd'))
  })

  it('拓扑更新时保留已有节点位置，新节点出生在邻居附近', () => {
    const layout = new ForceLayout()
    layout.setGraph(ids, links)
    while (layout.tick()) {
      // 先跑到收敛
    }
    const before = { ...layout.position('a')! }
    layout.setGraph([...ids, 'e'], [...links, ['a', 'e']])
    expect(layout.position('a')).toMatchObject(before)
    const spawned = layout.position('e')!
    expect(Math.hypot(spawned.x - before.x, spawned.y - before.y, spawned.z - before.z)).toBeLessThan(15)
  })
})
