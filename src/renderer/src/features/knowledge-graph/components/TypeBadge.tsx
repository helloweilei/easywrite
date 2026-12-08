import type { CSSProperties } from 'react'
import { KG_NODE_TYPE_LABELS, type KgNodeType } from '@shared/knowledge-graph'
import { cn } from '@renderer/lib/utils'
import { KG_TYPE_COLORS } from '../graph-palette'

/** 类型色点：带同色辉光，与 3D 场景中的节点颜色一致 */
export function TypeDot({ type, className }: { type: KgNodeType; className?: string }) {
  const color = KG_TYPE_COLORS[type]
  return (
    <span
      className={cn('inline-block h-2 w-2 shrink-0 rounded-full', className)}
      style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}` }}
    />
  )
}

/** 类型徽标：色点 + 中文类型名，描边取类型色 */
export function TypeBadge({ type, className }: { type: KgNodeType; className?: string }) {
  const style = { '--kg-type-color': KG_TYPE_COLORS[type] } as CSSProperties
  return (
    <span
      style={style}
      className={cn(
        'kg-type-badge inline-flex items-center gap-1.5 rounded-sm px-1.5 py-0.5 text-[11px] tracking-wider',
        className
      )}
    >
      <TypeDot type={type} className="h-1.5 w-1.5" />
      {KG_NODE_TYPE_LABELS[type]}
    </span>
  )
}
