import type { LucideIcon } from 'lucide-react'
import { Eye, Flag, Lightbulb, StickyNote } from 'lucide-react'
import type { ClueCardType, ClueEdgeStyle, ClueStatus } from '@shared/clues'

// 卡片类型视觉配置：集中管理图标、底色与强调色，新增卡片类型时只需在此补充并更新 shared/clues.ts。
// 颜色全部走语义令牌（warning/primary/success/muted），亮暗主题自动适配。

export type ClueTagVariant = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

export interface ClueCardVisual {
  icon: LucideIcon
  /** 卡片容器附加样式（边框/底色） */
  cardClass: string
  /** 类型图标颜色 */
  iconClass: string
  /** 小地图节点色块 */
  dotClass: string
}

export const CLUE_CARD_VISUALS: Record<ClueCardType, ClueCardVisual> = {
  note: {
    icon: StickyNote,
    cardClass: 'border-warning/50 bg-warning/10',
    iconClass: 'text-warning',
    dotClass: 'bg-warning'
  },
  clue: {
    icon: Lightbulb,
    cardClass: 'border-primary/50 border-l-4 border-l-primary bg-card',
    iconClass: 'text-primary',
    dotClass: 'bg-primary'
  },
  event: {
    icon: Flag,
    cardClass: 'border-success/50 bg-success/5',
    iconClass: 'text-success',
    dotClass: 'bg-success'
  },
  foreshadow: {
    icon: Eye,
    cardClass: 'border-dashed border-muted-foreground/40 bg-muted/30',
    iconClass: 'text-muted-foreground',
    dotClass: 'bg-muted-foreground'
  }
}

/** 状态徽标配色：待展开提醒、推进中信息、已回收成功、已埋设中性 */
export const CLUE_STATUS_VARIANTS: Record<ClueStatus, ClueTagVariant> = {
  open: 'warning',
  progress: 'info',
  resolved: 'success',
  planted: 'neutral'
}

export interface ClueEdgeStyleVisual {
  /** 无障碍名称（不参与界面展示） */
  label: string
  /** SVG 虚线模式；省略表示连续实线 */
  dasharray?: string
  /** 端点样式：点线用圆头让短划呈现为圆点 */
  linecap?: 'round'
}

/** 连线线型视觉配置：画布连线与工具条预览共用，新增线型时在 shared 与此处各补一项即可 */
export const CLUE_EDGE_STYLE_VISUALS: Record<ClueEdgeStyle, ClueEdgeStyleVisual> = {
  solid: { label: '实线' },
  dashed: { label: '虚线', dasharray: '6 5' },
  dotted: { label: '点线', dasharray: '0.5 5', linecap: 'round' },
  dashdot: { label: '点划线', dasharray: '8 4 0.5 4', linecap: 'round' }
}
