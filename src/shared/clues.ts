import { z } from 'zod'

// 线索板领域模型：每个项目一块自由画布，卡片记录灵感/线索/事件/伏笔，连线表达发展脉络。
// 类型与 zod schema 同源推导，主进程（落库校验）与渲染进程（画布交互）共用。

export const CLUE_CARD_TYPES = ['note', 'clue', 'event', 'foreshadow'] as const

export const clueCardTypeSchema = z.enum(CLUE_CARD_TYPES)

export type ClueCardType = z.infer<typeof clueCardTypeSchema>

export const CLUE_CARD_TYPE_LABELS: Record<ClueCardType, string> = {
  note: '灵感便签',
  clue: '线索卡',
  event: '事件卡',
  foreshadow: '伏笔卡'
}

export const CLUE_CARD_TYPE_HINTS: Record<ClueCardType, string> = {
  note: '随手记录点子、台词与片段',
  clue: '待展开或待回收的线索',
  event: '剧情事件与关键节点',
  foreshadow: '埋设与回收的伏笔'
}

/** 卡片状态枚举：不同卡片类型只使用其中一部分，空串表示无状态 */
export const CLUE_STATUS_VALUES = ['open', 'progress', 'resolved', 'planted'] as const

export const clueStatusSchema = z.enum(CLUE_STATUS_VALUES)

export type ClueStatus = z.infer<typeof clueStatusSchema>

export const CLUE_STATUS_LABELS: Record<ClueStatus, string> = {
  open: '待展开',
  progress: '推进中',
  resolved: '已回收',
  planted: '已埋设'
}

/** 每种卡片类型可切换的状态；灵感便签与事件卡不展示状态 */
export const CLUE_TYPE_STATUSES: Record<ClueCardType, readonly ClueStatus[]> = {
  note: [],
  clue: ['open', 'progress', 'resolved'],
  event: [],
  foreshadow: ['planted', 'resolved']
}

/** 连线预设线型：实线、虚线、点线、点划线 */
export const CLUE_EDGE_STYLES = ['solid', 'dashed', 'dotted', 'dashdot'] as const

export const clueEdgeStyleSchema = z.enum(CLUE_EDGE_STYLES)

export type ClueEdgeStyle = z.infer<typeof clueEdgeStyleSchema>

export const CLUE_TITLE_MAX = 120
export const CLUE_CONTENT_MAX = 2000
export const CLUE_EDGE_LABEL_MAX = 30
export const CLUE_MAX_NODES = 1000
export const CLUE_MAX_EDGES = 2000

export const CLUE_ZOOM_MIN = 0.25
export const CLUE_ZOOM_MAX = 2.5

/** 画布卡片：固定宽度、高度随内容自适应，坐标与尺寸均在画布世界坐标系中 */
export const clueNodeSchema = z.object({
  id: z.string().uuid(),
  type: clueCardTypeSchema,
  title: z.string().max(CLUE_TITLE_MAX).default(''),
  content: z.string().max(CLUE_CONTENT_MAX).default(''),
  status: clueStatusSchema.or(z.literal('')).catch('').default(''),
  x: z.number().finite(),
  y: z.number().finite(),
  /** 锁定位置：禁止拖拽移动，仍可编辑文字与连线 */
  locked: z.boolean().default(false)
})

export type ClueNode = z.infer<typeof clueNodeSchema>

/** 卡片间有向连线：由 source 指向 target */
export const clueEdgeSchema = z
  .object({
    id: z.string().uuid(),
    sourceId: z.string().uuid(),
    targetId: z.string().uuid(),
    label: z.string().max(CLUE_EDGE_LABEL_MAX).default(''),
    style: clueEdgeStyleSchema.catch('solid').default('solid'),
    /** 是否在末端绘制箭头，旧数据缺省为带箭头 */
    arrow: z.boolean().catch(true).default(true)
  })
  .refine((edge) => edge.sourceId !== edge.targetId, {
    message: '连线的两端不能是同一张卡片',
    path: ['targetId']
  })

export type ClueEdge = z.infer<typeof clueEdgeSchema>

export const clueViewportSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  zoom: z.number().finite().min(CLUE_ZOOM_MIN).max(CLUE_ZOOM_MAX)
})

export type ClueViewport = z.infer<typeof clueViewportSchema>

export const clueBoardSchema = z
  .object({
    nodes: z.array(clueNodeSchema).max(CLUE_MAX_NODES),
    edges: z.array(clueEdgeSchema).max(CLUE_MAX_EDGES),
    viewport: clueViewportSchema
  })
  .superRefine((board, ctx) => {
    const nodeIds = new Set(board.nodes.map((node) => node.id))
    if (nodeIds.size !== board.nodes.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['nodes'],
        message: '卡片 id 存在重复'
      })
    }
    const edgeIds = new Set(board.edges.map((edge) => edge.id))
    if (edgeIds.size !== board.edges.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['edges'],
        message: '连线 id 存在重复'
      })
    }
    for (const edge of board.edges) {
      if (nodeIds.has(edge.sourceId) && nodeIds.has(edge.targetId)) continue
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['edges'],
        message: '连线引用了不存在的卡片'
      })
      return
    }
  })

export type ClueBoard = z.infer<typeof clueBoardSchema>

/** 空白画布：每次返回新对象，避免共享引用被误改 */
export function createEmptyClueBoard(): ClueBoard {
  return { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }
}

// ---------------- IPC 入参 ----------------

export const clueProjectSchema = z.object({ projectId: z.string().uuid() })

export type ClueProjectInput = z.infer<typeof clueProjectSchema>

export const saveClueBoardSchema = z.object({
  projectId: z.string().uuid(),
  board: clueBoardSchema
})

export type SaveClueBoardInput = z.infer<typeof saveClueBoardSchema>
