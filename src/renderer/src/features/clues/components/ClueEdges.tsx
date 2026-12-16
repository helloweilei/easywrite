import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { ChevronDown, Pencil, Trash2 } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { cn } from '@renderer/lib/utils'
import {
  CLUE_EDGE_LABEL_MAX,
  CLUE_EDGE_STYLES,
  type ClueEdge,
  type ClueEdgeStyle,
  type ClueNode
} from '@shared/clues'
import { getEdgeGeometry, type EdgeGeometry, type NodeHeights } from '../model/geometry'
import { CLUE_EDGE_STYLE_VISUALS } from '../clue-style'

interface ClueEdgesProps {
  edges: readonly ClueEdge[]
  nodesById: ReadonlyMap<string, ClueNode>
  heights: NodeHeights
  selectedEdgeId: string | null
  editingEdgeId: string | null
  onSelectEdge: (edgeId: string) => void
  onEditEdge: (edgeId: string) => void
  onFinishEdit: (edgeId: string, label: string) => void
  onCancelEdit: () => void
  onSetEdgeStyle: (edgeId: string, style: ClueEdgeStyle) => void
  onSetEdgeArrow: (edgeId: string, arrow: boolean) => void
  onRemove: (edgeId: string) => void
}

/** 阻止连线标签/工具条的点击冒泡到画布背景 */
function stopPointer(event: PointerEvent | MouseEvent): void {
  event.stopPropagation()
}

/** 线型预览图形：只展示线段本身，不带箭头，避免与箭头选项混淆 */
function EdgeStyleGlyph({ style }: { style: ClueEdgeStyle }) {
  const visual = CLUE_EDGE_STYLE_VISUALS[style]
  return (
    <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
      <path
        d="M 1 5 H 21"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeDasharray={visual.dasharray}
        strokeLinecap={visual.linecap}
      />
    </svg>
  )
}

/** 箭头开关预览：有箭头时末端带三角，无箭头时只是一条线段 */
function EdgeArrowGlyph({ arrow }: { arrow: boolean }) {
  return (
    <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
      <path
        d={arrow ? 'M 1 5 H 16' : 'M 1 5 H 21'}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
      />
      {arrow && <path d="M 16 2 L 21 5 L 16 8 Z" fill="currentColor" />}
    </svg>
  )
}

const EDGE_ARROW_OPTIONS: readonly { value: boolean; label: string }[] = [
  { value: true, label: '带箭头' },
  { value: false, label: '不带箭头' }
]

const PICKER_TRIGGER_CLASS =
  'flex h-6 items-center gap-0.5 rounded px-1 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground'

interface EdgeArrowPickerProps {
  value: boolean
  onChange: (arrow: boolean) => void
}

/** 箭头下拉选择：触发器展示当前状态图形，展开后选择带箭头或不带箭头 */
function EdgeArrowPicker({ value, onChange }: EdgeArrowPickerProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="箭头" className={PICKER_TRIGGER_CLASS}>
          <EdgeArrowGlyph arrow={value} />
          <ChevronDown size={10} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="min-w-0 p-1">
        {EDGE_ARROW_OPTIONS.map((option) => (
          <DropdownMenuItem
            key={String(option.value)}
            aria-label={option.label}
            onSelect={() => onChange(option.value)}
            className={cn(
              'h-7 justify-center px-2 py-0',
              option.value === value
                ? 'bg-accent text-primary'
                : 'text-muted-foreground focus:text-accent-foreground'
            )}
          >
            <EdgeArrowGlyph arrow={option.value} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

interface EdgeStylePickerProps {
  value: ClueEdgeStyle
  onChange: (style: ClueEdgeStyle) => void
}

/** 线型下拉选择：触发器仅展示当前线型，展开后以图形列出全部预置样式 */
function EdgeStylePicker({ value, onChange }: EdgeStylePickerProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="线条样式" className={PICKER_TRIGGER_CLASS}>
          <EdgeStyleGlyph style={value} />
          <ChevronDown size={10} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="min-w-0 p-1">
        {CLUE_EDGE_STYLES.map((style) => (
          <DropdownMenuItem
            key={style}
            aria-label={CLUE_EDGE_STYLE_VISUALS[style].label}
            onSelect={() => onChange(style)}
            className={cn(
              'h-7 justify-center px-2 py-0',
              style === value
                ? 'bg-accent text-primary'
                : 'text-muted-foreground focus:text-accent-foreground'
            )}
          >
            <EdgeStyleGlyph style={style} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

interface EdgeLabelProps {
  edge: ClueEdge
  geometry: EdgeGeometry
  selected: boolean
  editing: boolean
  onSelect: () => void
  onEdit: () => void
  onFinishEdit: (label: string) => void
  onCancelEdit: () => void
  onSetStyle: (style: ClueEdgeStyle) => void
  onSetArrow: (arrow: boolean) => void
  onRemove: () => void
}

/** 连线标签：展示/双击编辑，选中时附带线型、箭头选择与删除操作条 */
function EdgeLabel({
  edge,
  geometry,
  selected,
  editing,
  onSelect,
  onEdit,
  onFinishEdit,
  onCancelEdit,
  onSetStyle,
  onSetArrow,
  onRemove
}: EdgeLabelProps) {
  const [draft, setDraft] = useState(edge.label)
  /** 按 Esc 取消编辑后跳过组件卸载可能补发的 blur 提交 */
  const cancelledRef = useRef(false)

  useEffect(() => {
    if (!editing) return
    cancelledRef.current = false
    setDraft(edge.label)
  }, [editing, edge.label])

  const commit = (): void => onFinishEdit(draft.trim().slice(0, CLUE_EDGE_LABEL_MAX))

  return (
    <>
      <div
        style={{ left: geometry.mid.x, top: geometry.mid.y }}
        className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
        onPointerDown={stopPointer}
        onDoubleClick={stopPointer}
      >
        {editing ? (
          <input
            autoFocus
            value={draft}
            maxLength={CLUE_EDGE_LABEL_MAX}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
              if (cancelledRef.current) {
                cancelledRef.current = false
                return
              }
              commit()
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                commit()
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                cancelledRef.current = true
                onCancelEdit()
              }
            }}
            placeholder="关系，如：导致 / 转折"
            className="h-6 w-32 select-text rounded-full border border-input bg-background px-2 text-center text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-ring"
          />
        ) : (
          (edge.label || selected) && (
            <button
              type="button"
              title="双击编辑连线标签"
              onClick={(event) => {
                event.stopPropagation()
                onSelect()
              }}
              onDoubleClick={(event) => {
                event.stopPropagation()
                onEdit()
              }}
              className={cn(
                'whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] leading-4 shadow-sm transition-colors',
                selected
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              )}
            >
              {edge.label || '＋ 标签'}
            </button>
          )
        )}
      </div>

      {selected && !editing && (
        <div
          style={{ left: geometry.mid.x, top: geometry.mid.y + 22 }}
          className="absolute z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-md border border-border bg-popover p-0.5 shadow-md"
          onPointerDown={stopPointer}
          onDoubleClick={stopPointer}
        >
          <EdgeStylePicker value={edge.style} onChange={onSetStyle} />
          <EdgeArrowPicker value={edge.arrow} onChange={onSetArrow} />
          <span className="mx-0.5 h-4 w-px bg-border" />
          <button
            type="button"
            title="编辑标签"
            onClick={onEdit}
            className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <Pencil size={11} />
          </button>
          <button
            type="button"
            title="删除连线"
            onClick={onRemove}
            className="rounded p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 size={11} />
          </button>
        </div>
      )}
    </>
  )
}

/** 连线层：SVG 路径 + 箭头 + HTML 标签（置于世界坐标变换层内） */
export function ClueEdges({
  edges,
  nodesById,
  heights,
  selectedEdgeId,
  editingEdgeId,
  onSelectEdge,
  onEditEdge,
  onFinishEdit,
  onCancelEdit,
  onSetEdgeStyle,
  onSetEdgeArrow,
  onRemove
}: ClueEdgesProps) {
  const geometries = edges
    .map((edge) => ({ edge, geometry: getEdgeGeometry(edge, nodesById, heights) }))
    .filter((item): item is { edge: ClueEdge; geometry: EdgeGeometry } => item.geometry !== null)

  return (
    <>
      <svg
        className="pointer-events-none absolute left-0 top-0 overflow-visible"
        width={1}
        height={1}
        aria-hidden="true"
      >
        <defs>
          <marker
            id="clue-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="hsl(var(--muted-foreground))" />
          </marker>
          <marker
            id="clue-arrow-selected"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="hsl(var(--primary))" />
          </marker>
        </defs>
        {geometries.map(({ edge, geometry }) => {
          const selected = edge.id === selectedEdgeId
          const styleVisual = CLUE_EDGE_STYLE_VISUALS[edge.style]
          return (
            <g key={edge.id}>
              <path
                d={geometry.path}
                fill="none"
                stroke={selected ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))'}
                strokeWidth={selected ? 2 : 1.5}
                strokeDasharray={styleVisual.dasharray}
                strokeLinecap={styleVisual.linecap}
                markerEnd={
                  edge.arrow
                    ? selected
                      ? 'url(#clue-arrow-selected)'
                      : 'url(#clue-arrow)'
                    : undefined
                }
              />
              <path
                d={geometry.path}
                fill="none"
                stroke="transparent"
                strokeWidth={16}
                style={{ pointerEvents: 'stroke' }}
                className="cursor-pointer"
                onPointerDown={(event) => {
                  event.stopPropagation()
                  onSelectEdge(edge.id)
                }}
                onDoubleClick={(event) => {
                  event.stopPropagation()
                  onEditEdge(edge.id)
                }}
              />
            </g>
          )
        })}
      </svg>

      {geometries.map(({ edge, geometry }) => (
        <EdgeLabel
          key={`${edge.id}-label`}
          edge={edge}
          geometry={geometry}
          selected={edge.id === selectedEdgeId}
          editing={edge.id === editingEdgeId}
          onSelect={() => onSelectEdge(edge.id)}
          onEdit={() => onEditEdge(edge.id)}
          onFinishEdit={(label) => onFinishEdit(edge.id, label)}
          onCancelEdit={onCancelEdit}
          onSetStyle={(style) => onSetEdgeStyle(edge.id, style)}
          onSetArrow={(arrow) => onSetEdgeArrow(edge.id, arrow)}
          onRemove={() => onRemove(edge.id)}
        />
      ))}
    </>
  )
}
