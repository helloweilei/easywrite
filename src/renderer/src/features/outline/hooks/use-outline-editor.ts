import { useCallback, useEffect, useMemo, useState } from 'react'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { buildTree, type TreeNode } from '@shared/outline-tree'
import { unwrap } from '@renderer/lib/ipc'
import { useDraftStream } from '@renderer/lib/use-draft-stream'
import { useAppStore } from '@renderer/store/app'
import type { OutlineNode, OutlineNodeType } from '@shared/types'
import { defaultNodeTitle } from '@shared/outline-title'

export interface OutlineEditor {
  nodes: OutlineNode[]
  tree: TreeNode[]
  /** 总纲节点：每本书唯一，决定新增卷/章节的默认父节点 */
  rootNode: OutlineNode | null
  error: string | null
  generating: boolean
  /** AI 生成大纲时已接收的字数：用来在按钮上显示进度，避免只有转圈 */
  generatingChars: number
  /** 待删除节点（驱动确认弹窗） */
  deleting: OutlineNode | null
  setDeleting: (node: OutlineNode | null) => void
  confirmRemove: () => void
  collapsed: Set<string>
  toggleCollapse: (id: string) => void
  draggingId: string | null
  dropTargetId: string | null
  beginDrag: (id: string) => void
  endDrag: () => void
  hoverDropTarget: (id: string | null) => void
  dropOn: (target: OutlineNode) => void
  generate: () => void
  addRoot: () => void
  addVolume: () => void
  addChapter: () => void
  addChild: (parent: OutlineNode, childType: OutlineNodeType) => void
  /** 保存节点标题与正文；成功返回 true，供弹窗决定是否关闭 */
  saveNode: (id: string, title: string, content: string) => Promise<boolean>
  moveSibling: (node: OutlineNode, direction: -1 | 1) => void
  createChapterFromNode: (nodeId: string) => void
  /** 跳转到已关联的章节正文（创作页） */
  openChapter: (chapterId: string) => void
}

/**
 * 大纲编辑器的数据与操作：加载、AI 生成、增删改、同级排序与拖拽换父。
 * 只维护节点数据与请求错误，不涉及任何渲染细节，便于单独演进与测试。
 */
export function useOutlineEditor(): OutlineEditor {
  const projectId = useAppStore((state) => state.projectId)
  const openChapter = useAppStore((state) => state.openChapter)

  const [nodes, setNodes] = useState<OutlineNode[]>([])
  const [error, setError] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)
  const [deleting, setDeleting] = useState<OutlineNode | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropTargetId, setDropTargetId] = useState<string | null>(null)
  // 大纲是 JSON 输出，不能直接渲染原文；用「已接收字数」证明模型在持续产出
  const { streams, clear } = useDraftStream('outline')
  const generatingChars = projectId ? (streams[projectId]?.length ?? 0) : 0

  const tree = useMemo(() => buildTree(nodes), [nodes])
  const rootNode = nodes.find((node) => node.type === 'root') ?? null

  const reportError = useCallback((cause: unknown) => {
    setError(cause instanceof Error ? cause.message : String(cause))
  }, [])

  const load = useCallback(async () => {
    if (!projectId) return
    try {
      setNodes(unwrap(await window.api.outline.get(projectId)))
    } catch (cause) {
      reportError(cause)
    }
  }, [projectId, reportError])

  useEffect(() => {
    setCollapsed(new Set())
    void load()
    // 增删改排序 / AI 生成 / 章节关联都会广播大纲变更
    const off = window.api.events.on(IPC_EVENTS.outlineChanged, () => void load())
    return off
  }, [load])

  const generate = async () => {
    if (!projectId) return
    setGenerating(true)
    setError(null)
    clear(projectId)
    try {
      unwrap(await window.api.outline.generate(projectId))
    } catch (cause) {
      reportError(cause)
    } finally {
      setGenerating(false)
      clear(projectId)
    }
  }

  const createNode = async (title: string, parentId: string | null, type: OutlineNodeType) => {
    if (!projectId) return
    setError(null)
    try {
      unwrap(await window.api.outline.create({ projectId, title, parentId, type }))
    } catch (cause) {
      reportError(cause)
    }
  }

  const addRoot = () => void createNode('总纲', null, 'root')
  const addVolume = () => void createNode(defaultNodeTitle('volume'), rootNode?.id ?? null, 'volume')
  const addChapter = () =>
    void createNode(defaultNodeTitle('chapter'), rootNode?.id ?? null, 'chapter')
  const addChild = (parent: OutlineNode, childType: OutlineNodeType) =>
    void createNode(defaultNodeTitle(childType), parent.id, childType)

  const saveNode = async (id: string, title: string, content: string): Promise<boolean> => {
    setError(null)
    try {
      const updated = unwrap(await window.api.outline.save({ id, title, content }))
      setNodes((previous) => previous.map((node) => (node.id === id ? updated : node)))
      return true
    } catch (cause) {
      reportError(cause)
      return false
    }
  }

  const removeNode = async (node: OutlineNode) => {
    try {
      unwrap(await window.api.outline.remove(node.id))
    } catch (cause) {
      reportError(cause)
    }
  }

  const confirmRemove = () => {
    if (deleting) void removeNode(deleting)
  }

  /** 应用移动：失败时重新加载，避免界面停留在错误的顺序上 */
  const applyMove = async (nodeId: string, parentId: string | null, index: number) => {
    setError(null)
    try {
      unwrap(await window.api.outline.move({ nodeId, parentId, index }))
    } catch (cause) {
      reportError(cause)
      void load()
    }
  }

  /** 同级上移/下移：取该父下的兄弟序列，交换后用 move 重排 */
  const moveSibling = async (node: OutlineNode, direction: -1 | 1) => {
    const siblings = nodes
      .filter((item) => item.parentId === node.parentId)
      .sort((a, b) => a.order - b.order)
    const index = siblings.findIndex((item) => item.id === node.id)
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= siblings.length) return
    const reordered = [...siblings]
    reordered.splice(targetIndex, 0, reordered.splice(index, 1)[0])
    await applyMove(node.id, node.parentId, reordered.findIndex((item) => item.id === node.id))
  }

  /**
   * 拖拽落点语义：同父 = 插到目标之后（同级重排）；异父 = 成为目标的最后一个子节点。
   * 类型合法性（如细纲只能挂章节下）由主进程校验，失败会重新加载以免界面与数据错位。
   */
  const dropOn = async (target: OutlineNode) => {
    setDropTargetId(null)
    const dragged = draggingId ? nodes.find((node) => node.id === draggingId) : null
    setDraggingId(null)
    if (!dragged || dragged.id === target.id) return

    if (dragged.parentId === target.parentId) {
      const siblings = nodes
        .filter((node) => node.parentId === target.parentId && node.id !== dragged.id)
        .sort((a, b) => a.order - b.order)
      const index = siblings.findIndex((node) => node.id === target.id)
      await applyMove(dragged.id, target.parentId, index + 1)
      return
    }
    // 挂为目标末尾子节点：index 传大数由主进程收敛到末尾
    await applyMove(dragged.id, target.id, Number.MAX_SAFE_INTEGER)
  }

  /** 用大纲节点创建空白章节并跳转；正文生成由用户在创作页显式触发 */
  const createChapterFromNode = async (nodeId: string) => {
    if (!projectId) return
    setError(null)
    try {
      const chapterId = unwrap(await window.api.outline.createChapter({ projectId, nodeId }))
      openChapter(chapterId)
    } catch (cause) {
      reportError(cause)
    }
  }

  const toggleCollapse = (id: string) => {
    setCollapsed((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return {
    nodes,
    tree,
    rootNode,
    error,
    generating,
    generatingChars,
    deleting,
    setDeleting,
    confirmRemove,
    collapsed,
    toggleCollapse,
    draggingId,
    dropTargetId,
    beginDrag: setDraggingId,
    endDrag: () => {
      setDraggingId(null)
      setDropTargetId(null)
    },
    hoverDropTarget: setDropTargetId,
    dropOn: (target) => void dropOn(target),
    generate: () => void generate(),
    addRoot,
    addVolume,
    addChapter,
    addChild,
    saveNode,
    moveSibling: (node, direction) => void moveSibling(node, direction),
    createChapterFromNode: (nodeId) => void createChapterFromNode(nodeId),
    openChapter
  }
}
