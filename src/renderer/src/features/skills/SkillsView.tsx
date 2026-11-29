import { useCallback, useEffect, useState } from 'react'
import { Palette, Pencil, Plus, Trash2, Wrench } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { PageShell } from '@renderer/components/ui/page-shell'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { Tag } from '@renderer/components/ui/tag'
import { unwrap } from '@renderer/lib/ipc'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { Skill, StylePreset } from '@shared/types'
import { PromptBlockDialog, type PromptBlock } from './PromptBlockDialog'

type BlockKind = 'style' | 'skill'

interface BlockCardProps {
  block: Skill | StylePreset
  onEdit: () => void
  onRemove: () => void
}

/** 单个片段卡片：展示名称、来源与指导文本；内置条目不可编辑删除 */
function BlockCard({ block, onEdit, onRemove }: BlockCardProps) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">{block.name}</span>
        <Tag variant={block.isBuiltin ? 'neutral' : 'info'}>{block.isBuiltin ? '内置' : '自定义'}</Tag>
        {!block.isBuiltin && (
          <span className="flex shrink-0 items-center gap-1">
            <Button variant="ghost" size="icon" title="编辑" onClick={onEdit}>
              <Pencil size={16} />
            </Button>
            <Button variant="ghost" size="icon" title="删除" onClick={onRemove}>
              <Trash2 size={16} className="text-destructive" />
            </Button>
          </span>
        )}
      </div>
      {block.description && (
        <p className="mt-1 text-xs text-muted-foreground">{block.description}</p>
      )}
      <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
        {block.prompt}
      </p>
    </div>
  )
}

/**
 * 技能与文风管理页：集中维护两类提示词片段。
 * - 写作技能：可多选组合的「手法」（对话自然、画面感、钩子结尾…），作用于行文技巧。
 * - 文风预设：单选的整体「语言风格基线」（平实/细腻/冷硬/幽默），作用于叙述口吻。
 * 二者独立叠加注入生成提示，互不替代。
 */
export function SkillsView() {
  const [styles, setStyles] = useState<StylePreset[]>([])
  const [skills, setSkills] = useState<Skill[]>([])
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ kind: BlockKind; target: PromptBlock | null } | null>(
    null
  )
  const [deleting, setDeleting] = useState<{ kind: BlockKind; block: PromptBlock } | null>(null)

  const load = useCallback(async () => {
    try {
      setStyles(unwrap(await window.api.style.list()))
      setSkills(unwrap(await window.api.skill.list()))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    void load()
    // 创作页新建技能/文风后同步刷新，避免两处列表不一致
    const offStyle = window.api.events.on(IPC_EVENTS.styleChanged, () => void load())
    const offSkill = window.api.events.on(IPC_EVENTS.skillChanged, () => void load())
    return () => {
      offStyle()
      offSkill()
    }
  }, [load])

  const remove = async (kind: BlockKind, id: string) => {
    setError(null)
    try {
      if (kind === 'style') unwrap(await window.api.style.remove(id))
      else unwrap(await window.api.skill.remove(id))
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const renderSection = (
    kind: BlockKind,
    title: string,
    hint: string,
    blocks: (Skill | StylePreset)[]
  ) => (
    <section className="mt-6 first:mt-0">
      <div className="mb-1 flex items-center gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          {kind === 'skill' ? <Wrench size={15} /> : <Palette size={15} />}
          {title}
          <Tag variant="neutral">{blocks.length}</Tag>
        </h2>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          onClick={() => setEditing({ kind, target: null })}
        >
          <Plus size={14} /> 新建{kind === 'skill' ? '技能' : '文风'}
        </Button>
      </div>
      <p className="mb-3 text-xs text-muted-foreground">{hint}</p>

      {blocks.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
          暂无{title}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {blocks.map((block) => (
            <BlockCard
              key={block.id}
              block={block}
              onEdit={() =>
                setEditing({ kind, target: block as PromptBlock })
              }
              onRemove={() => setDeleting({ kind, block: block as PromptBlock })}
            />
          ))}
        </div>
      )}
    </section>
  )

  return (
    <PageShell
      title="技能与文风"
      description="技能是可组合的写作手法（可多选），文风是整体语言风格基线（单选）。两者会叠加注入生成提示词，互不替代。"
      contentClassName="max-w-4xl"
    >
      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {renderSection(
        'skill',
        '写作技能',
        '写作时在「创作」页多选组合，例如「对话自然 + 画面感」；每条是一段可叠加的手法指导。',
        skills
      )}

      {renderSection(
        'style',
        '文风预设',
        '写作时单选一个作为整章的语言风格基线；技能在它之上做局部增强。',
        styles
      )}

      {editing && (
        <PromptBlockDialog
          open
          onOpenChange={(open) => !open && setEditing(null)}
          kind={editing.kind}
          initial={editing.target}
          onSaved={() => void load()}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`删除「${deleting?.block.name ?? ''}」`}
        description="删除后无法恢复；已在使用该片段的项目下次生成时会自动跳过它。"
        confirmText="删除"
        destructive
        onConfirm={() => deleting && void remove(deleting.kind, deleting.block.id)}
      />
    </PageShell>
  )
}
