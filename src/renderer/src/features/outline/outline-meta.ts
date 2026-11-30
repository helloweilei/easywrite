import { BookOpen, CircleDot, Layers, ScrollText } from 'lucide-react'
import type { OutlineNodeType } from '@shared/types'
import { OUTLINE_TYPE_LABEL } from '@shared/outline-title'

/** 各类型节点的中文名与图标：树节点、按钮文案、提示语共用同一份定义 */
export const OUTLINE_TYPE_META: Record<OutlineNodeType, { label: string; icon: typeof ScrollText }> = {
  root: { label: OUTLINE_TYPE_LABEL.root, icon: ScrollText },
  volume: { label: OUTLINE_TYPE_LABEL.volume, icon: Layers },
  chapter: { label: OUTLINE_TYPE_LABEL.chapter, icon: BookOpen },
  beat: { label: OUTLINE_TYPE_LABEL.beat, icon: CircleDot }
}

/** 各类型节点允许创建的子节点类型：root -> 卷、volume -> 章、chapter -> 细纲 */
export const OUTLINE_CHILD_TYPE: Partial<Record<OutlineNodeType, OutlineNodeType>> = {
  root: 'volume',
  volume: 'chapter',
  chapter: 'beat'
}
