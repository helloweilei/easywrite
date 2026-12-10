import { useMemo, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Network, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react'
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

/** 右侧详情面板：节点信息、AI 扩展、关系列表与底部的探索入口 */
export function NodeInspector({ actions }: { actions: GraphActions }) {
  const graph = useKnowledgeGraphStore((state) => state.graph)
  const projectId = useKnowledgeGraphStore((state) => state.projectId)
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
        <div className="min-w-0 flex-1 flex gap-2 items-center">
          <h3 className="kg-title mt-2 break-words text-lg font-semibold leading-snug">{node.name}</h3>
          <TypeBadge type={node.type} />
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

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <section className="mt-4">
          <h3 className="kg-section-title mb-1.5">描述</h3>
          <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
            {node.description ||
              (projectId
                ? '暂无描述，可点击「编辑」补充，或用「AI 扩展」推演。'
                : '暂无描述，可点击「编辑」补充。')}
          </p>
        </section>

        <section className="mt-5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h3 className="kg-section-title">关系 · {relations.length}</h3>
            <Button
              variant="ghost"
              size="sm"
              title="添加关系"
              onClick={() => openDialog({ kind: 'edge', sourceId: node.id })}
              className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <Plus size={12} />
              关系
            </Button>
          </div>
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

      <div className="border-t border-primary/10 p-3 flex gap-2">
        {/* AI 扩展依赖作品资料（角色 / 世界观），未关联作品时不提供 */}
        {projectId &&
          <Button
            variant="outline"
            className="w-full gap-1.5 border-primary/20 bg-primary/5 text-xs mb-2"
            disabled={isBusy}
            onClick={() => openDialog({ kind: 'ai-expand', nodeId: node.id })}
          >
            <Sparkles size={14} />
            AI 扩展
          </Button>
        }
        <Button
          variant="outline"
          onClick={() => startExplore(node.id)}
          className={cn(
            'w-full gap-1.5 border-primary/20 bg-primary/5 text-xs',
            isExploringThis && 'border-primary/70 text-primary'
          )}
        >
          <Network size={14} />
          {isExploringThis ? '探索中' : '探索'}
        </Button>
      </div>
    </aside>
  )
}
