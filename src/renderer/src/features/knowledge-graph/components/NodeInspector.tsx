import { useMemo, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Crosshair,
  Network,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import type { KgEdge, KgNode } from '@shared/knowledge-graph'
import { Button } from '@renderer/components/ui/button'
import { cn } from '@renderer/lib/utils'
import type { GraphActions } from '../hooks/use-graph-actions'
import { useKnowledgeGraphStore } from '../store'
import { TypeBadge, TypeDot } from './TypeBadge'

interface RelationItem {
  edge: KgEdge
  other: KgNode
  isOutgoing: boolean
}

/** 右侧详情面板：节点信息、操作（定位 / 探索 / AI 扩展 / 编辑 / 删除）与关系列表 */
export function NodeInspector({ actions }: { actions: GraphActions }) {
  const graph = useKnowledgeGraphStore((state) => state.graph)
  const selectedNodeId = useKnowledgeGraphStore((state) => state.selectedNodeId)
  const explore = useKnowledgeGraphStore((state) => state.explore)
  const isBusy = useKnowledgeGraphStore((state) => state.pendingTask !== null)
  const { select, requestFocus, startExplore, openDialog } = useKnowledgeGraphStore.getState()

  const node = graph.nodes.find((item) => item.id === selectedNodeId)

  const relations = useMemo<RelationItem[]>(() => {
    if (!node) return []
    const nodeById = new Map(graph.nodes.map((item) => [item.id, item]))
    return graph.edges.flatMap((edge) => {
      const isOutgoing = edge.sourceId === node.id
      if (!isOutgoing && edge.targetId !== node.id) return []
      const other = nodeById.get(isOutgoing ? edge.targetId : edge.sourceId)
      return other ? [{ edge, other, isOutgoing }] : []
    })
  }, [graph, node])

  if (!node) return null
  const isExploringThis = explore?.rootId === node.id

  return (
    <aside className="kg-panel kg-inspector flex w-80 shrink-0 flex-col border-l border-primary/15">
      <div className="flex items-start gap-2 p-4 pb-3">
        <div className="min-w-0 flex-1">
          <TypeBadge type={node.type} />
          <h2 className="kg-title mt-2 break-words text-lg font-semibold leading-snug">{node.name}</h2>
        </div>
        <button
          type="button"
          aria-label="关闭详情"
          onClick={() => select(null)}
          className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
        >
          <X size={16} />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1.5 px-4">
        <ActionButton icon={<Crosshair size={14} />} label="定位" onClick={() => requestFocus(node.id)} />
        <ActionButton
          icon={<Network size={14} />}
          label={isExploringThis ? '探索中' : '探索'}
          isActive={isExploringThis}
          onClick={() => startExplore(node.id)}
        />
        <ActionButton
          icon={<Sparkles size={14} />}
          label="AI 扩展"
          disabled={isBusy}
          onClick={() => openDialog({ kind: 'ai-expand', nodeId: node.id })}
        />
        <ActionButton
          icon={<Pencil size={14} />}
          label="编辑"
          onClick={() => openDialog({ kind: 'node', node })}
        />
        <ActionButton
          icon={<Plus size={14} />}
          label="关系"
          onClick={() => openDialog({ kind: 'edge', sourceId: node.id })}
        />
        <ActionButton
          icon={<Trash2 size={14} />}
          label="删除"
          isDanger
          onClick={() => openDialog({ kind: 'delete-node', nodeId: node.id })}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <section className="mt-4">
          <h3 className="kg-section-title mb-1.5">描述</h3>
          <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
            {node.description || '暂无描述，可点击「编辑」补充，或用「AI 扩展」推演。'}
          </p>
        </section>

        <section className="mt-5">
          <h3 className="kg-section-title mb-1.5">关系 · {relations.length}</h3>
          {relations.length === 0 && <p className="text-xs text-muted-foreground">还没有关系</p>}
          <ul className="space-y-1">
            {relations.map(({ edge, other, isOutgoing }) => (
              <li
                key={edge.id}
                className="group flex items-center gap-1.5 rounded border border-primary/10 bg-primary/5 px-2 py-1.5 text-xs"
              >
                {isOutgoing ? (
                  <ArrowRight size={12} className="shrink-0 text-primary" />
                ) : (
                  <ArrowLeft size={12} className="shrink-0 text-muted-foreground" />
                )}
                <span className="kg-relation-tag shrink-0">{edge.relation}</span>
                <button
                  type="button"
                  onClick={() => requestFocus(other.id)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:text-primary"
                  title={edge.description || undefined}
                >
                  <TypeDot type={other.type} />
                  <span className="truncate">{other.name}</span>
                </button>
                <button
                  type="button"
                  aria-label="编辑关系"
                  onClick={() => openDialog({ kind: 'edge', sourceId: node.id, edge })}
                  className="shrink-0 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
                >
                  <Pencil size={12} />
                </button>
                <button
                  type="button"
                  aria-label="删除关系"
                  onClick={() => void actions.removeEdge(edge.id)}
                  className="shrink-0 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                >
                  <Trash2 size={12} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </aside>
  )
}

interface ActionButtonProps {
  icon: ReactNode
  label: string
  onClick: () => void
  disabled?: boolean
  isActive?: boolean
  isDanger?: boolean
}

function ActionButton({ icon, label, onClick, disabled, isActive, isDanger }: ActionButtonProps) {
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'h-8 gap-1 border-primary/20 bg-primary/5 px-1 text-xs',
        isActive && 'border-primary/70 text-primary',
        isDanger && 'hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive'
      )}
    >
      {icon}
      {label}
    </Button>
  )
}
