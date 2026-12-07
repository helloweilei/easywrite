import { ArrowRight, BookOpen, Plus } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import type { OutlineNode, OutlineNodeType } from '@shared/types'
import { OUTLINE_TYPE_META } from './outline-meta'

interface OutlineNodeActionsProps {
  node: OutlineNode
  /** 该类型允许创建的子节点类型；叶子节点为 undefined，不显示新增按钮 */
  childType?: OutlineNodeType
  onCreateChapter: () => void
  onOpenChapter: (chapterId: string) => void
  onAddChild: (parent: OutlineNode, childType: OutlineNodeType) => void
}

/**
 * 节点底部的联动操作：章节节点可创建/前往正文，非叶子节点可新增下级。
 * 标题与正文的编辑集中在弹窗内，卡片上始终展示这些操作。
 */
export function OutlineNodeActions({
  node,
  childType,
  onCreateChapter,
  onOpenChapter,
  onAddChild
}: OutlineNodeActionsProps) {
  const meta = OUTLINE_TYPE_META[node.type]
  const { chapterId } = node

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {node.type === 'chapter' &&
        (chapterId ? (
          <>
            <Button
              variant="outline"
              size="sm"
              title="跳转到已创建的章节正文"
              onClick={() => onOpenChapter(chapterId)}
            >
              前往章节
              <ArrowRight size={14} />
            </Button>
            <span className="text-xs text-muted-foreground">已关联章节，可在创作页精修</span>
          </>
        ) : (
          <>
            <Button
              variant="outline"
              size="sm"
              title="创建空白章节并跳转，正文在创作页生成或编写"
              onClick={onCreateChapter}
            >
              <BookOpen size={14} /> 创建章节
            </Button>
            {/* 明确区分「已有细纲」与「已有正文」，避免把大纲内容误认为正文已创建 */}
            <span className="text-xs text-muted-foreground">尚未创建正文</span>
          </>
        ))}

      {childType && (
        <Button
          variant="ghost"
          size="sm"
          title={`在该${meta.label}下新增${OUTLINE_TYPE_META[childType].label}`}
          onClick={() => onAddChild(node, childType)}
        >
          <Plus size={14} /> 新增{OUTLINE_TYPE_META[childType].label}
        </Button>
      )}
    </div>
  )
}
