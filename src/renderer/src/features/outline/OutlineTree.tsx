import { useMemo } from 'react'
import type { TreeNode } from '@shared/outline-tree'
import type { OutlineEditor } from './hooks/use-outline-editor'
import { OutlineNodeItem } from './OutlineNodeItem'

interface OutlineTreeProps {
  editor: OutlineEditor
}

/**
 * 卷/章的展示序号：按树的中序遍历累加，卷内章节连续编号（跨卷不重置），与阅读顺序一致。
 * 卷与章各自独立计数，其他类型不参与编号。
 */
function numberOutlineNodes(tree: TreeNode[]): Map<string, number> {
  const numbers = new Map<string, number>()
  let volumeCount = 0
  let chapterCount = 0
  const walk = (list: TreeNode[]) => {
    for (const item of list) {
      if (item.node.type === 'volume') {
        volumeCount += 1
        numbers.set(item.node.id, volumeCount)
      } else if (item.node.type === 'chapter') {
        chapterCount += 1
        numbers.set(item.node.id, chapterCount)
      }
      walk(item.children)
    }
  }
  walk(tree)
  return numbers
}

/**
 * 递归渲染大纲树：把编辑器状态映射为节点卡片所需的扁平属性。
 * 节点序号在此统一计算，卡片本身不关心树的顺序。
 */
export function OutlineTree({ editor }: OutlineTreeProps) {
  const ordinals = useMemo(() => numberOutlineNodes(editor.tree), [editor.tree])

  const renderTree = (list: TreeNode[], depth: number): React.ReactNode =>
    list.map((item) => (
      <OutlineNodeItem
        key={item.node.id}
        tree={item}
        depth={depth}
        ordinal={ordinals.get(item.node.id)}
        collapsed={editor.collapsed.has(item.node.id)}
        dragging={editor.draggingId === item.node.id}
        dropTarget={editor.dropTargetId === item.node.id}
        onToggleCollapse={() => editor.toggleCollapse(item.node.id)}
        onDragStart={() => editor.beginDrag(item.node.id)}
        onDragEnd={editor.endDrag}
        onDragOver={() => editor.hoverDropTarget(item.node.id)}
        onDragLeave={() => editor.hoverDropTarget(null)}
        onDrop={() => editor.dropOn(item.node)}
        onSave={editor.saveNode}
        onRemove={editor.setDeleting}
        onAddChild={editor.addChild}
        onMoveSibling={editor.moveSibling}
        onCreateChapter={editor.createChapterFromNode}
        onOpenChapter={editor.openChapter}
      >
        {renderTree(item.children, depth + 1)}
      </OutlineNodeItem>
    ))

  return <ul className="flex flex-col gap-2">{renderTree(editor.tree, 0)}</ul>
}
