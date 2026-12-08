import { useState, type FormEvent } from 'react'
import {
  KG_DESCRIPTION_MAX,
  KG_NAME_MAX,
  KG_NODE_TYPE_LABELS,
  KG_NODE_TYPES,
  type KgNode,
  type KgNodeType
} from '@shared/knowledge-graph'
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
import { TypeDot } from './TypeBadge'

interface NodeFormDialogProps {
  /** 缺省表示新建 */
  node?: KgNode
  actions: GraphActions
  onClose: () => void
}

/** 新建 / 编辑节点：类型、名称、描述 */
export function NodeFormDialog({ node, actions, onClose }: NodeFormDialogProps) {
  const [type, setType] = useState<KgNodeType>(node?.type ?? 'character')
  const [name, setName] = useState(node?.name ?? '')
  const [description, setDescription] = useState(node?.description ?? '')
  const [isSaving, setIsSaving] = useState(false)
  const canSubmit = name.trim().length > 0 && !isSaving

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (!canSubmit) return
    setIsSaving(true)
    const saved = await actions.saveNode({ id: node?.id, type, name: name.trim(), description })
    setIsSaving(false)
    if (saved) onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <form onSubmit={(event) => void handleSubmit(event)} className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>{node ? '编辑节点' : '新建节点'}</DialogTitle>
            <DialogDescription>人物、势力、地点、物品、事件、线索或设定，都可以成为图谱中的节点。</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {KG_NODE_TYPES.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setType(option)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                    option === type
                      ? 'border-primary bg-primary/15 text-foreground'
                      : 'border-border text-muted-foreground hover:border-primary/50'
                  )}
                >
                  <TypeDot type={option} />
                  {KG_NODE_TYPE_LABELS[option]}
                </button>
              ))}
            </div>
            <label className="block space-y-1.5">
              <span className="text-xs text-muted-foreground">名称</span>
              <Input
                autoFocus
                value={name}
                maxLength={KG_NAME_MAX}
                onChange={(event) => setName(event.target.value)}
                placeholder="如：林风、青云宗、断剑"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs text-muted-foreground">描述</span>
              <Textarea
                rows={6}
                value={description}
                maxLength={KG_DESCRIPTION_MAX}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="身份、特征、在故事中的作用……"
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
