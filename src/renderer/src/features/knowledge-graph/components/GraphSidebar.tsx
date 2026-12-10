import { useMemo, useState, type KeyboardEvent } from 'react'
import { Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { KG_NODE_TYPE_LABELS, KG_NODE_TYPES, type KgNode } from '@shared/knowledge-graph'
import { normalizeKgName } from '@shared/knowledge-graph-ops'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { cn } from '@renderer/lib/utils'
import { useKnowledgeGraphStore } from '../store'
import { TypeDot } from './TypeBadge'

/** 列表最多渲染的条数：图谱很大时避免一次挂载上千个 DOM 节点，搜索可以缩小范围 */
const LIST_LIMIT = 300

function matchesQuery(node: KgNode, query: string): boolean {
  if (!query) return true
  return normalizeKgName(node.name).includes(query) || node.description.includes(query)
}

/** 左侧栏：搜索定位、类型筛选（图例）与节点清单 */
export function GraphSidebar() {
  const graph = useKnowledgeGraphStore((state) => state.graph)
  const hiddenTypes = useKnowledgeGraphStore((state) => state.hiddenTypes)
  const selectedNodeId = useKnowledgeGraphStore((state) => state.selectedNodeId)
  const toggleType = useKnowledgeGraphStore((state) => state.toggleType)
  const showAllTypes = useKnowledgeGraphStore((state) => state.showAllTypes)
  const requestFocus = useKnowledgeGraphStore((state) => state.requestFocus)
  const openDialog = useKnowledgeGraphStore((state) => state.openDialog)
  const isBusy = useKnowledgeGraphStore((state) => state.pendingTask !== null)
  const [query, setQuery] = useState('')

  const countsByType = useMemo(() => {
    const counts = new Map<string, number>()
    for (const node of graph.nodes) counts.set(node.type, (counts.get(node.type) ?? 0) + 1)
    return counts
  }, [graph.nodes])

  const normalizedQuery = normalizeKgName(query)
  const matchedNodes = useMemo(
    () =>
      graph.nodes
        .filter((node) => !hiddenTypes.includes(node.type) && matchesQuery(node, normalizedQuery))
        .sort((first, second) =>
          first.type === second.type
            ? first.name.localeCompare(second.name, 'zh-CN')
            : KG_NODE_TYPES.indexOf(first.type) - KG_NODE_TYPES.indexOf(second.type)
        ),
    [graph.nodes, hiddenTypes, normalizedQuery]
  )

  // 回车直接定位第一个匹配项：搜索即定位
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter' || matchedNodes.length === 0) return
    requestFocus(matchedNodes[0].id)
  }

  return (
    <aside className="kg-panel flex w-60 shrink-0 flex-col border-r border-primary/15">
      <div className="p-3">
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="搜索节点，回车定位"
            className="h-8 border-primary/25 bg-background/40 pl-8 text-xs"
          />
        </div>
      </div>

      <section className="px-3 pb-2">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="kg-section-title">图例 · 筛选</span>
          {hiddenTypes.length > 0 && (
            <button type="button" onClick={showAllTypes} className="text-[11px] text-primary hover:underline">
              全部显示
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1">
          {KG_NODE_TYPES.map((type) => {
            const isHidden = hiddenTypes.includes(type)
            return (
              <button
                key={type}
                type="button"
                onClick={() => toggleType(type)}
                className={cn(
                  'flex items-center gap-1.5 rounded border border-transparent px-2 py-1 text-xs transition-colors hover:border-primary/30 hover:bg-primary/5',
                  isHidden && 'opacity-35'
                )}
              >
                <TypeDot type={type} />
                <span>{KG_NODE_TYPE_LABELS[type]}</span>
                <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                  {countsByType.get(type) ?? 0}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <div className="mx-3 border-t border-primary/10" />

      <section className="flex min-h-0 flex-1 flex-col pt-2">
        <div className="flex items-center justify-between px-3 pb-1.5">
          <span className="kg-section-title">节点</span>
          <div className="flex items-center gap-2">
            {/* 新建节点放在节点清单旁：通用图谱与作品图谱都从这里创建 */}
            <Button
              variant="ghost"
              size="sm"
              title="新建节点"
              disabled={isBusy}
              onClick={() => openDialog({ kind: 'node' })}
              className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <Plus size={12} />
              新建节点
            </Button>
            <span className="font-mono text-[10px] text-muted-foreground">
              {matchedNodes.length}/{graph.nodes.length}
            </span>
          </div>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
          {matchedNodes.slice(0, LIST_LIMIT).map((node) => (
            <li
              key={node.id}
              className={cn(
                'group flex items-center rounded pr-1 transition-colors hover:bg-primary/10',
                node.id === selectedNodeId && 'kg-list-active'
              )}
            >
              <button
                type="button"
                onClick={() => requestFocus(node.id)}
                className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-xs"
              >
                <TypeDot type={node.type} />
                <span className="min-w-0 flex-1 truncate">{node.name}</span>
              </button>
              {/* 编辑 / 删除放在节点行右侧：选中、悬停或聚焦时出现 */}
              <div
                className={cn(
                  'flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100',
                  node.id === selectedNodeId && 'opacity-100'
                )}
              >
                <button
                  type="button"
                  aria-label={`编辑节点 ${node.name}`}
                  title="编辑"
                  onClick={() => openDialog({ kind: 'node', node })}
                  className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
                >
                  <Pencil size={12} />
                </button>
                <button
                  type="button"
                  aria-label={`删除节点 ${node.name}`}
                  title="删除"
                  onClick={() => openDialog({ kind: 'delete-node', nodeId: node.id })}
                  className="rounded p-1 text-muted-foreground transition-colors hover:text-destructive"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </li>
          ))}
          {matchedNodes.length === 0 && (
            <li className="px-2 py-6 text-center text-xs text-muted-foreground">
              {graph.nodes.length === 0 ? '图谱还是空的' : '没有匹配的节点'}
            </li>
          )}
        </ul>
      </section>
    </aside>
  )
}
