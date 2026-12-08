import { useMemo, useState, type FormEvent } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import {
  KG_DESCRIPTION_MAX,
  KG_RELATION_MAX,
  KG_RELATION_SUGGESTIONS,
  type KgEdge
} from '@shared/knowledge-graph'
import { normalizeKgName } from '@shared/knowledge-graph-ops'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { Input, Textarea } from '@renderer/components/ui/input'
import { cn } from '@renderer/lib/utils'
import type { GraphActions } from '../hooks/use-graph-actions'
import { useKnowledgeGraphStore } from '../store'
import { TypeDot } from './TypeBadge'

/** 目标节点候选列表的展示上限 */
const CANDIDATE_LIMIT = 80

interface EdgeFormDialogProps {
  /** 从哪个节点发起添加（新建时作为默认起点） */
  anchorId: string
  edge?: KgEdge
  actions: GraphActions
  onClose: () => void
}

/** 新建 / 编辑关系：选择另一端节点、方向与关系名 */
export function EdgeFormDialog({ anchorId, edge, actions, onClose }: EdgeFormDialogProps) {
  const nodes = useKnowledgeGraphStore((state) => state.graph.nodes)
  const initialOtherId = edge ? (edge.sourceId === anchorId ? edge.targetId : edge.sourceId) : null
  const [otherId, setOtherId] = useState<string | null>(initialOtherId)
  // 关系有方向：默认锚点节点为起点；编辑入向关系时保持原方向
  const [isAnchorSource, setIsAnchorSource] = useState(edge ? edge.sourceId === anchorId : true)
  const [relation, setRelation] = useState(edge?.relation ?? '')
  const [description, setDescription] = useState(edge?.description ?? '')
  const [query, setQuery] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const anchor = nodes.find((node) => node.id === anchorId)
  const other = nodes.find((node) => node.id === otherId)
  const candidates = useMemo(() => {
    const normalized = normalizeKgName(query)
    return nodes
      .filter((node) => node.id !== anchorId && normalizeKgName(node.name).includes(normalized))
      .slice(0, CANDIDATE_LIMIT)
  }, [nodes, anchorId, query])

  const canSubmit = Boolean(otherId) && relation.trim().length > 0 && !isSaving

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (!canSubmit || !otherId) return
    setIsSaving(true)
    const saved = await actions.saveEdge({
      id: edge?.id,
      sourceId: isAnchorSource ? anchorId : otherId,
      targetId: isAnchorSource ? otherId : anchorId,
      relation: relation.trim(),
      description
    })
    setIsSaving(false)
    if (saved) onClose()
  }

  const sourceName = isAnchorSource ? anchor?.name : (other?.name ?? '？')
  const targetName = isAnchorSource ? (other?.name ?? '？') : anchor?.name

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <form onSubmit={(event) => void handleSubmit(event)} className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>{edge ? '编辑关系' : '添加关系'}</DialogTitle>
            <DialogDescription>关系有方向，例如「林风 → 师徒 → 玄机子」表示林风是玄机子的徒弟。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="flex items-center gap-2 rounded-md border border-primary/25 bg-primary/5 px-3 py-2 text-sm">
              <span className="truncate font-medium">{sourceName}</span>
              <span className="kg-relation-tag shrink-0">{relation.trim() || '关系'}</span>
              <span className="truncate font-medium">{targetName}</span>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto h-7 shrink-0 px-2 text-xs"
                onClick={() => setIsAnchorSource((value) => !value)}
              >
                <ArrowLeftRight size={12} />
                调换方向
              </Button>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">另一端节点</span>
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索节点名称"
                className="h-8 text-xs"
              />
              <ul className="max-h-40 overflow-y-auto rounded-md border border-border p-1">
                {candidates.map((node) => (
                  <li key={node.id}>
                    <button
                      type="button"
                      onClick={() => setOtherId(node.id)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                        node.id === otherId && 'bg-primary/15 text-primary'
                      )}
                    >
                      <TypeDot type={node.type} />
                      <span className="truncate">{node.name}</span>
                    </button>
                  </li>
                ))}
                {candidates.length === 0 && (
                  <li className="px-2 py-3 text-center text-xs text-muted-foreground">没有可选的节点，请先新建</li>
                )}
              </ul>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">关系名称</span>
              <Input
                value={relation}
                maxLength={KG_RELATION_MAX}
                onChange={(event) => setRelation(event.target.value)}
                placeholder="如：师徒、敌对、持有"
              />
              <div className="flex flex-wrap gap-1">
                {KG_RELATION_SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => setRelation(suggestion)}
                    className="rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs text-muted-foreground">补充说明（可选）</span>
              <Textarea
                rows={3}
                value={description}
                maxLength={KG_DESCRIPTION_MAX}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>
              取消
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {isSaving ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
