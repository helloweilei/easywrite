import { Copy, Lock, Pencil, Trash2, Unlock } from 'lucide-react'
import type { ContextMenuItem } from '@renderer/components/ui/context-menu'
import {
  CLUE_CARD_TYPE_LABELS,
  CLUE_CARD_TYPES,
  type ClueCardType,
  type ClueNode
} from '@shared/clues'
import { CLUE_CARD_VISUALS } from '../clue-style'

export interface NodeContextMenuActions {
  changeNodeType: (nodeId: string, type: ClueCardType) => void
  startEditingNode: (nodeId: string) => void
  duplicateSelection: () => void
  toggleNodeLock: (nodeId: string) => void
  deleteNodeById: (nodeId: string) => void
}

/**
 * 构建卡片右键菜单项：类型转换、编辑、复制、锁定与删除。
 * 菜单项集中在此处维护，画布只需传入当前卡片与动作集合。
 */
export function buildNodeContextMenuItems(
  node: ClueNode,
  actions: NodeContextMenuActions
): ContextMenuItem[] {
  return [
    ...CLUE_CARD_TYPES.filter((type) => type !== node.type).map((type) => {
      const Icon = CLUE_CARD_VISUALS[type].icon
      return {
        id: `type-${type}`,
        label: `转为${CLUE_CARD_TYPE_LABELS[type]}`,
        icon: <Icon size={13} />,
        onSelect: () => actions.changeNodeType(node.id, type)
      }
    }),
    {
      id: 'edit',
      label: '编辑内容',
      icon: <Pencil size={13} />,
      onSelect: () => actions.startEditingNode(node.id)
    },
    {
      id: 'duplicate',
      label: '复制卡片',
      icon: <Copy size={13} />,
      onSelect: actions.duplicateSelection
    },
    {
      id: 'lock',
      label: node.locked ? '解锁位置' : '锁定位置',
      icon: node.locked ? <Unlock size={13} /> : <Lock size={13} />,
      onSelect: () => actions.toggleNodeLock(node.id)
    },
    {
      id: 'delete',
      label: '删除卡片',
      icon: <Trash2 size={13} />,
      danger: true,
      onSelect: () => actions.deleteNodeById(node.id)
    }
  ]
}
