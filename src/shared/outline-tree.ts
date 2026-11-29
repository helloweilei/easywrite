import type { OutlineNode } from './types'

export interface TreeNode {
  node: OutlineNode
  children: TreeNode[]
}

/**
 * 由扁平大纲节点列表构建树（纯函数，供渲染与测试共用）。
 * 输入约定：服务端已按「父分组 + 组内 sort_order」返回，但本函数仍对每层
 * 显式按 order 排序，保证任意输入顺序下结构稳定。
 * 父节点缺失的孤儿节点归入顶层，避免数据异常时整棵子树消失。
 */
export function buildTree(nodes: OutlineNode[]): TreeNode[] {
  const byParent = new Map<string | null, OutlineNode[]>()
  for (const node of nodes) {
    const group = byParent.get(node.parentId) ?? []
    group.push(node)
    byParent.set(node.parentId, group)
  }

  const knownIds = new Set(nodes.map((n) => n.id))
  const topLevel = (byParent.get(null) ?? []).concat(
    nodes.filter((n) => n.parentId !== null && !knownIds.has(n.parentId))
  )

  const attach = (list: OutlineNode[]): TreeNode[] =>
    list
      .map((node) => ({
        node,
        children: attach((byParent.get(node.id) ?? []).slice().sort((a, b) => a.order - b.order))
      }))
      .sort((a, b) => a.node.order - b.node.order)

  return attach(topLevel)
}
