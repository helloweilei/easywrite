import { useCallback, useEffect, useState } from 'react'
import { Check, Pencil, Plus, Trash2, Wrench } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { Button } from '@renderer/components/ui/button'
import { unwrap } from '@renderer/lib/ipc'
import { cn } from '@renderer/lib/utils'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { Skill } from '@shared/types'
import { PromptBlockDialog, type PromptBlock } from '@renderer/features/settings/PromptBlockDialog'

interface GenerationSettingsProps {
  /** 当前勾选的写作技巧 id 列表 */
  skillIds: string[]
  onSkillToggle: (id: string) => void
}

/**
 * 生成设置条：写作技巧多选组合。
 * 文风已提升为项目属性（在「项目信息」中统一设置），此处不再提供文风选择。
 * 选择结果由父组件拼进 GenerationOptions 随生成请求下发。
 */
export function GenerationSettings({ skillIds, onSkillToggle }: GenerationSettingsProps) {
  const [skills, setSkills] = useState<Skill[]>([])
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<PromptBlock | null>(null)
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    try {
      setSkills(unwrap(await window.api.skill.list()))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    void load()
    // 设置页增删改写作技巧后同步刷新，避免两处列表不一致
    const offSkill = window.api.events.on(IPC_EVENTS.skillChanged, () => void load())
    return offSkill
  }, [load])

  const removeSkill = async (id: string) => {
    setError(null)
    try {
      unwrap(await window.api.skill.remove(id))
      if (skillIds.includes(id)) onSkillToggle(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" title="选择写作技巧（可组合）">
              <Wrench size={14} /> 写作技巧
              {skillIds.length > 0 ? `（${skillIds.length}）` : ''}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            {/* 多选不再关闭菜单：onSelect 阻止默认收起，可连续勾选多个技巧 */}
            <p className="px-2 py-1 text-xs text-muted-foreground">
              可多选组合 · 选择后菜单保持打开
            </p>
            {skills.length === 0 && (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">暂无写作技巧</p>
            )}
            {skills.map((skill) => (
              <DropdownMenuItem
                key={skill.id}
                onSelect={(event) => {
                  event.preventDefault()
                  onSkillToggle(skill.id)
                }}
              >
                <span
                  className={cn(
                    'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border',
                    skillIds.includes(skill.id)
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-input'
                  )}
                >
                  {skillIds.includes(skill.id) && <Check size={10} />}
                </span>
                <span className="truncate" title={skill.description || skill.name}>
                  {skill.name}
                </span>
                <span className="ml-auto flex shrink-0 items-center gap-1">
                  <Pencil
                    size={13}
                    className="text-muted-foreground"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      setEditing(skill as PromptBlock)
                    }}
                  />
                  {/* 内置技巧可编辑但不可删除，删除入口仅对自定义条目开放 */}
                  {!skill.isBuiltin && (
                    <Trash2
                      size={13}
                      className="text-destructive"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        void removeSkill(skill.id)
                      }}
                    />
                  )}
                </span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setCreating(true)}>
              <Plus size={14} /> 新建写作技巧…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {error && <span className="text-xs text-destructive">{error}</span>}
      </div>

      {(creating || editing) && (
        <PromptBlockDialog
          open
          onOpenChange={(open) => {
            if (open) return
            setCreating(false)
            setEditing(null)
          }}
          kind="skill"
          initial={editing}
          onSaved={() => void load()}
        />
      )}
    </>
  )
}
