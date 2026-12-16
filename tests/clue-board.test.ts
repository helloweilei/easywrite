import { describe, expect, it } from 'vitest'
import {
  CLUE_CARD_TYPE_LABELS,
  CLUE_EDGE_STYLES,
  CLUE_TYPE_STATUSES,
  clueBoardSchema,
  createEmptyClueBoard,
  type ClueBoard,
  type ClueNode
} from '../src/shared/clues'
import {
  addNode,
  connectNodes,
  cycleNodeStatus,
  defaultStatusForType,
  duplicateNodes,
  moveNodes,
  removeEdge,
  removeNodes,
  setEdgeArrow,
  setEdgeStyle,
  updateEdge,
  updateNode
} from '../src/renderer/src/features/clues/model/board-ops'
import {
  CARD_WIDTH,
  fitViewport,
  getEdgeGeometry,
  screenToWorld,
  worldToScreen,
  zoomViewportAt,
  type NodeHeights
} from '../src/renderer/src/features/clues/model/geometry'

const NODE_A = '11111111-1111-4111-8111-111111111111'
const NODE_B = '22222222-2222-4222-8222-222222222222'
const NODE_C = '33333333-3333-4333-8333-333333333333'
const EDGE_1 = '44444444-4444-4444-8444-444444444444'
const EDGE_2 = '55555555-5555-4555-8555-555555555555'

/** 可预测且符合 uuid 约束的 id 序列，便于断言副本 id */
function idSequence(prefix = 'aaaaaaaa-aaaa-4aaa-8aaa-'): () => string {
  let next = 0
  return () => `${prefix}${String(++next).padStart(12, '0')}`
}

function node(id: string, overrides: Partial<ClueNode> = {}): ClueNode {
  return {
    id,
    type: 'note',
    title: '',
    content: '',
    status: '',
    x: 0,
    y: 0,
    locked: false,
    ...overrides
  }
}

function boardWith(nodes: ClueNode[], edges: ClueBoard['edges'] = []): ClueBoard {
  return { nodes, edges, viewport: { x: 0, y: 0, zoom: 1 } }
}

describe('board-ops 卡片操作', () => {
  it('新增卡片追加到节点列表', () => {
    const board = addNode(createEmptyClueBoard(), node(NODE_A, { content: '开头' }))
    expect(board.nodes).toHaveLength(1)
    expect(board.nodes[0].content).toBe('开头')
  })

  it('更新卡片内容与位置；无变化时返回原引用', () => {
    const board = boardWith([node(NODE_A)])
    const updated = updateNode(board, NODE_A, { title: '新标题', content: '正文' })
    expect(updated.nodes[0]).toMatchObject({ title: '新标题', content: '正文' })
    expect(updateNode(updated, NODE_A, { title: '新标题' })).toBe(updated)
    expect(updateNode(board, NODE_C, { title: '不存在' })).toBe(board)
  })

  it('切换卡片类型时自动对齐状态', () => {
    const board = boardWith([node(NODE_A, { type: 'note', status: '' })])
    const asClue = updateNode(board, NODE_A, { type: 'clue' })
    expect(asClue.nodes[0]).toMatchObject({ type: 'clue', status: 'open' })
    const asNote = updateNode(asClue, NODE_A, { type: 'note' })
    expect(asNote.nodes[0].status).toBe('')
    const asForeshadow = updateNode(asClue, NODE_A, { type: 'foreshadow' })
    expect(asForeshadow.nodes[0].status).toBe('planted')
  })

  it('状态按类型允许的序列循环切换', () => {
    let board = boardWith([node(NODE_A, { type: 'clue', status: 'open' })])
    board = cycleNodeStatus(board, NODE_A)
    expect(board.nodes[0].status).toBe('progress')
    board = cycleNodeStatus(board, NODE_A)
    expect(board.nodes[0].status).toBe('resolved')
    board = cycleNodeStatus(board, NODE_A)
    expect(board.nodes[0].status).toBe('open')
    // 无状态的卡片循环不产生变化
    const note = boardWith([node(NODE_B)])
    expect(cycleNodeStatus(note, NODE_B)).toBe(note)
    expect(CLUE_TYPE_STATUSES.foreshadow).toEqual(['planted', 'resolved'])
    expect(defaultStatusForType('foreshadow')).toBe('planted')
  })

  it('批量移动跳过锁定卡片，位移为零时返回原引用', () => {
    const board = boardWith([
      node(NODE_A, { x: 10, y: 20 }),
      node(NODE_B, { x: 30, y: 40, locked: true })
    ])
    const moved = moveNodes(board, [NODE_A, NODE_B], 5, -10, { skipLocked: true })
    expect(moved.nodes[0]).toMatchObject({ x: 15, y: 10 })
    expect(moved.nodes[1]).toMatchObject({ x: 30, y: 40 })
    expect(moveNodes(board, [NODE_A], 0, 0)).toBe(board)
  })

  it('删除卡片时级联清理相连连线', () => {
    const board = boardWith(
      [node(NODE_A), node(NODE_B), node(NODE_C)],
      [
        { id: EDGE_1, sourceId: NODE_A, targetId: NODE_B, label: '', style: 'solid', arrow: true },
        { id: EDGE_2, sourceId: NODE_B, targetId: NODE_C, label: '', style: 'dashed', arrow: true }
      ]
    )
    const next = removeNodes(board, [NODE_A])
    expect(next.nodes.map((item) => item.id)).toEqual([NODE_B, NODE_C])
    expect(next.edges.map((edge) => edge.id)).toEqual([EDGE_2])
    expect(removeNodes(board, [])).toBe(board)
  })

  it('复制选中卡片时同步复制它们之间的连线并生成新 id', () => {
    const board = boardWith(
      [
        node(NODE_A, { x: 0, y: 0, locked: true }),
        node(NODE_B, { x: 200, y: 100 }),
        node(NODE_C, { x: 500, y: 0 })
      ],
      [{ id: EDGE_1, sourceId: NODE_A, targetId: NODE_B, label: '导致', style: 'solid', arrow: true }]
    )
    const { board: next, newIds } = duplicateNodes(board, [NODE_A, NODE_B], idSequence(), 30)
    expect(newIds).toHaveLength(2)
    expect(next.nodes).toHaveLength(5)
    const copyA = next.nodes.find((item) => item.id === newIds[0])
    expect(copyA).toMatchObject({ x: 30, y: 30, locked: false })
    // 仅复制选中集合内部的连线，且端点映射到副本
    expect(next.edges).toHaveLength(2)
    expect(next.edges[1]).toMatchObject({
      sourceId: newIds[0],
      targetId: newIds[1],
      label: '导致'
    })
    expect(next.edges[1].id).not.toBe(EDGE_1)
  })
})

describe('board-ops 连线操作', () => {
  it('拒绝自连、端点缺失与重复连线', () => {
    const board = boardWith([node(NODE_A), node(NODE_B)])
    const nextId = idSequence()
    expect(connectNodes(board, NODE_A, NODE_A, nextId)).toBeNull()
    expect(connectNodes(board, NODE_A, NODE_C, nextId)).toBeNull()
    const first = connectNodes(board, NODE_A, NODE_B, nextId)
    expect(first).not.toBeNull()
    expect(connectNodes(first!.board, NODE_A, NODE_B, nextId)).toBeNull()
  })

  it('支持更新标签、切换预置线型与删除连线', () => {
    const board = boardWith(
      [node(NODE_A), node(NODE_B)],
      [{ id: EDGE_1, sourceId: NODE_A, targetId: NODE_B, label: '', style: 'solid', arrow: true }]
    )
    const labeled = updateEdge(board, EDGE_1, { label: '伏笔' })
    expect(labeled.edges[0].label).toBe('伏笔')
    expect(updateEdge(labeled, EDGE_1, { label: '伏笔' })).toBe(labeled)
    expect(setEdgeStyle(labeled, EDGE_1, 'dashed').edges[0].style).toBe('dashed')
    expect(setEdgeStyle(labeled, EDGE_1, 'dotted').edges[0].style).toBe('dotted')
    expect(setEdgeStyle(labeled, EDGE_1, 'dashdot').edges[0].style).toBe('dashdot')
    expect(setEdgeStyle(labeled, EDGE_1, 'solid')).toBe(labeled)
    expect(CLUE_EDGE_STYLES).toEqual(['solid', 'dashed', 'dotted', 'dashdot'])
    expect(setEdgeArrow(labeled, EDGE_1, false).edges[0].arrow).toBe(false)
    expect(setEdgeArrow(labeled, EDGE_1, true)).toBe(labeled)
    expect(removeEdge(labeled, EDGE_1).edges).toEqual([])
    expect(removeEdge(labeled, EDGE_2)).toBe(labeled)
  })

  it('卡片类型中文标签完整', () => {
    expect(Object.keys(CLUE_CARD_TYPE_LABELS)).toEqual(['note', 'clue', 'event', 'foreshadow'])
  })
})

describe('clues schema 校验', () => {
  it('合法画布可解析并补全默认字段', () => {
    const parsed = clueBoardSchema.parse({
      nodes: [{ id: NODE_A, type: 'clue', x: 1, y: 2 }],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 }
    })
    expect(parsed.nodes[0]).toMatchObject({ title: '', content: '', status: '', locked: false })
  })

  it('连线线型解析预置样式，未知样式回退为实线', () => {
    const parsed = clueBoardSchema.parse({
      nodes: [node(NODE_A), node(NODE_B)],
      edges: [{ id: EDGE_1, sourceId: NODE_A, targetId: NODE_B, style: 'dashdot' }],
      viewport: { x: 0, y: 0, zoom: 1 }
    })
    expect(parsed.edges[0].style).toBe('dashdot')
    // 旧数据没有 arrow 字段时默认带箭头
    expect(parsed.edges[0].arrow).toBe(true)
    const fallback = clueBoardSchema.parse({
      nodes: [node(NODE_A), node(NODE_B)],
      edges: [{ id: EDGE_1, sourceId: NODE_A, targetId: NODE_B, style: 'unknown-style' }],
      viewport: { x: 0, y: 0, zoom: 1 }
    })
    expect(fallback.edges[0].style).toBe('solid')
  })

  it('拒绝悬空连线与重复卡片 id', () => {
    expect(
      clueBoardSchema.safeParse({
        nodes: [node(NODE_A)],
        edges: [{ id: EDGE_1, sourceId: NODE_A, targetId: NODE_B }],
        viewport: { x: 0, y: 0, zoom: 1 }
      }).success
    ).toBe(false)
    expect(
      clueBoardSchema.safeParse({
        nodes: [node(NODE_A), node(NODE_A)],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 }
      }).success
    ).toBe(false)
  })
})

describe('geometry 坐标与连线几何', () => {
  const viewport = { x: 120, y: -40, zoom: 1.5 }

  it('屏幕坐标与世界坐标可逆转换', () => {
    const world = screenToWorld({ x: 300, y: 200 }, viewport)
    const screen = worldToScreen(world, viewport)
    expect(screen.x).toBeCloseTo(300)
    expect(screen.y).toBeCloseTo(200)
  })

  it('以锚点缩放后锚点下的世界坐标不变', () => {
    const anchor = { x: 400, y: 260 }
    const before = screenToWorld(anchor, viewport)
    const zoomed = zoomViewportAt(viewport, anchor, 2.25)
    const after = screenToWorld(anchor, zoomed)
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
    expect(zoomed.zoom).toBe(2.25)
  })

  it('缩放会被限制在合法范围内', () => {
    expect(zoomViewportAt(viewport, { x: 0, y: 0 }, 99).zoom).toBe(2.5)
    expect(zoomViewportAt(viewport, { x: 0, y: 0 }, 0.01).zoom).toBe(0.25)
  })

  it('连线从源卡片右侧中点指向目标卡片左侧中点', () => {
    const board = boardWith([
      node(NODE_A, { x: 0, y: 0 }),
      node(NODE_B, { x: 400, y: 100 })
    ])
    const heights: NodeHeights = { [NODE_A]: 120, [NODE_B]: 80 }
    const edge = {
      id: EDGE_1,
      sourceId: NODE_A,
      targetId: NODE_B,
      label: '',
      style: 'solid' as const,
      arrow: true
    }
    const geometry = getEdgeGeometry(edge, new Map(board.nodes.map((item) => [item.id, item])), heights)
    expect(geometry).not.toBeNull()
    expect(geometry!.start).toEqual({ x: CARD_WIDTH, y: 60 })
    expect(geometry!.end).toEqual({ x: 400, y: 140 })
    expect(geometry!.mid).toEqual({ x: (CARD_WIDTH + 400) / 2, y: 100 })
    expect(getEdgeGeometry({ ...edge, targetId: NODE_C }, new Map(board.nodes.map((item) => [item.id, item])), heights)).toBeNull()
  })

  it('适应画布将全部卡片包围盒居中显示', () => {
    const nodes = [node(NODE_A, { x: 0, y: 0 }), node(NODE_B, { x: 400, y: 200 })]
    const heights: NodeHeights = { [NODE_A]: 100, [NODE_B]: 100 }
    const fitted = fitViewport(nodes, heights, { width: 1000, height: 800 }, 50)
    const centerX = ((0 + 400 + CARD_WIDTH) / 2) * fitted.zoom + fitted.x
    const centerY = ((0 + 200 + 100) / 2) * fitted.zoom + fitted.y
    expect(centerX).toBeCloseTo(500)
    expect(centerY).toBeCloseTo(400)
    expect(fitViewport([], heights, { width: 1000, height: 800 })).toEqual({ x: 0, y: 0, zoom: 1 })
  })
})
