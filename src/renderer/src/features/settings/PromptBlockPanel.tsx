import { useCallback, useEffect, useState } from 'react'
import { Palette, Pencil, Plus, Trash2, Wrench, type LucideIcon } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { Tag } from '@renderer/components/ui/tag'
import { unwrap } from '@renderer/lib/ipc'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { Skill, StylePreset } from '@shared/types'
import { PromptBlockDialog, type PromptBlock } from './PromptBlockDialog'

type BlockKind = 'skill' | 'style'

/** 两个 Tab 的文案与图标配置：写作技巧是可组合手法，文风是项目级语言基线 */
const PANEL_META: Record<
  BlockKind,
  { title: string; icon: LucideIcon; createLabel: string; hint: string }
> = {
  skill: {
    title: '写作技巧',
    icon: Wrench,
    createLabel: '新建技巧',
    hint: '写作时在「创作」页多选组合，例如「对话自然 + 画面感」；每条是一段可叠加的手法指导。'
  },
  style: {
    title: '文风预设',
    icon: Palette,
    createLabel: '新建文风',
    hint: '在「项目信息」中选择一个作为整本书的语言风格基线，同一项目统一使用；写作技巧在它之上做局部增强。'
  }
}

interface BlockCardProps {
  block: Skill | StylePreset
  onEdit: () => void
  onRemove: () => void
}

/** 单个片段卡片：内置条目同样可编辑，但不能删除（内置基线需保留） */
function BlockCard({ block, onEdit, onRemove }: BlockCardProps) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">{block.name}</span>
        <Tag variant={block.isBuiltin ? 'neutral' : 'info'}>{block.isBuiltin ? '内置' : '自定义'}</Tag>
        <span className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="icon" title="编辑" onClick={onEdit}>
            <Pencil size={16} />
          </Button>
          {!block.isBuiltin && (
            <Button variant="ghost" size="icon" title="删除" onClick={onRemove}>
              <Trash2 size={16} className="text-destructive" />
            </Button>
          )}
        </span>
      </div>
      {block.description && (
        <p className="mt-1 text-xs text-muted-foreground">{block.description}</p>
      )}
      {/*
        技巧正文默认折叠为 4 行（超出显示省略号），完整内容通过 title 在悬停时展示，
        不用浮层/展开：浮层会被设置页的滚动容器裁掉，展开会让列表高度跳动。
      */}
      <p
        title={block.prompt}
        className="mt-2 line-clamp-4 cursor-default whitespace-pre-wrap text-sm leading-6 text-muted-foreground"
      >
        {block.prompt}
      </p>
    </div>
  )
}

interface PromptBlockPanelProps {
  kind: BlockKind
}

/** 提示词片段管理面板：写作技巧 / 文风预设共用一个实现，按 kind 切换数据源与文案 */
export function PromptBlockPanel({ kind }: PromptBlockPanelProps) {
  const meta = PANEL_META[kind]
  const PanelIcon = meta.icon
  const [blocks, setBlocks] = useState<(Skill | StylePreset)[]>([])
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<PromptBlock | null>(null)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<PromptBlock | null>(null)

  const load = useCallback(async () => {
    try {
      setBlocks(
        kind === 'style' ? unwrap(await window.api.style.list()) : unwrap(await window.api.skill.list())
      )
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [kind])

  useEffect(() => {
    void load()
    // 创作页就地编辑同一批片段时同步刷新
    const offStyle = window.api.events.on(IPC_EVENTS.styleChanged, () => void load())
    const offSkill = window.api.events.on(IPC_EVENTS.skillChanged, () => void load())
    return () => {
      offStyle()
      offSkill()
    }
  }, [load])

  const remove = async (id: string) => {
    setError(null)
    try {
      if (kind === 'style') unwrap(await window.api.style.remove(id))
      else unwrap(await window.api.skill.remove(id))
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <section>
      <div className="mb-1 flex items-center gap-2">
        <h2 className="flex items-center gap-1.5 text-base font-semibold">
          <PanelIcon size={16} />
          {meta.title}
          <Tag variant="neutral">{blocks.length}</Tag>
        </h2>
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => setCreating(true)}>
          <Plus size={14} /> {meta.createLabel}
        </Button>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">{meta.hint}</p>

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {blocks.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
          暂无{meta.title}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {blocks.map((block) => (
            <BlockCard
              key={block.id}
              block={block}
              onEdit={() => setEditing(block as PromptBlock)}
              onRemove={() => setDeleting(block as PromptBlock)}
            />
          ))}
        </div>
      )}

      {(creating || editing) && (
        <PromptBlockDialog
          open
          onOpenChange={(open) => {
            if (open) return
            setCreating(false)
            setEditing(null)
          }}
          kind={kind}
          initial={editing}
          onSaved={() => void load()}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`删除「${deleting?.name ?? ''}」`}
        description="删除后无法恢复；正在使用该片段的项目下次生成时会自动跳过它。"
        confirmText="删除"
        destructive
        onConfirm={() => deleting && void remove(deleting.id)}
      />
    </section>
  )
}
