import { useCallback, useEffect, useState } from 'react'
import { Check, Palette, Pencil, Plus, Trash2, Wrench } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { Button } from '@renderer/components/ui/button'
import { unwrap } from '@renderer/lib/ipc'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { Skill, StylePreset } from '@shared/types'
import { PromptBlockDialog, type PromptBlock } from './PromptBlockDialog'

interface GenerationSettingsProps {
  /** 当前选中的文风预设 id；null = 不指定（默认作家口吻） */
  stylePresetId: string | null
  onStyleChange: (id: string | null) => void
  /** 当前勾选的技能 id 列表 */
  skillIds: string[]
  onSkillToggle: (id: string) => void
}

/**
 * 生成设置条：文风预设（单选）+ 写作技能（多选组合）。
 * 内置条目只可选择，自定义条目支持就地新建/编辑/删除；
 * 选择结果由父组件拼进 GenerationOptions 随生成请求下发。
 */
export function GenerationSettings({
  stylePresetId,
  onStyleChange,
  skillIds,
  onSkillToggle
}: GenerationSettingsProps) {
  const [styles, setStyles] = useState<StylePreset[]>([])
  const [skills, setSkills] = useState<Skill[]>([])
  const [error, setError] = useState<string | null>(null)
  // { kind, target } 控制弹窗：target 为 null 表示新建
  const [editing, setEditing] = useState<{ kind: 'style' | 'skill'; target: PromptBlock | null } | null>(
    null
  )

  const load = useCallback(async () => {
    try {
      setStyles(unwrap(await window.api.style.list()))
      setSkills(unwrap(await window.api.skill.list()))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    void load()
    // 自定义条目在别处（如其他窗口）增删时同步刷新
    const offStyle = window.api.events.on(IPC_EVENTS.styleChanged, () => void load())
    const offSkill = window.api.events.on(IPC_EVENTS.skillChanged, () => void load())
    return () => {
      offStyle()
      offSkill()
    }
  }, [load])

  const removeBlock = async (kind: 'style' | 'skill', id: string) => {
    setError(null)
    try {
      if (kind === 'style') {
        unwrap(await window.api.style.remove(id))
        if (stylePresetId === id) onStyleChange(null)
      } else {
        unwrap(await window.api.skill.remove(id))
        if (skillIds.includes(id)) onSkillToggle(id)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const currentStyle = styles.find((s) => s.id === stylePresetId)

  return (
    <>
      <div className="flex items-center gap-2">
        {/* 文风：单选 */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" title="选择文风预设">
              <Palette size={14} /> 文风{currentStyle ? `：${currentStyle.name}` : ''}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onClick={() => onStyleChange(null)}>
              {!currentStyle && <Check size={14} />}
              <span className={!currentStyle ? 'ml-0' : 'ml-[22px]'}>默认（不指定）</span>
            </DropdownMenuItem>
            {styles.map((style) => (
              <DropdownMenuItem key={style.id} onClick={() => onStyleChange(style.id)}>
                {style.id === stylePresetId ? (
                  <Check size={14} className="shrink-0" />
                ) : (
                  <span className="w-[14px] shrink-0" />
                )}
                <span className="truncate">{style.name}</span>
                {style.isBuiltin ? (
                  <span className="ml-auto text-xs text-muted-foreground">内置</span>
                ) : (
                  <span className="ml-auto flex shrink-0 items-center gap-1">
                    <Pencil
                      size={13}
                      className="text-muted-foreground"
                      onClick={(e) => {
                        e.stopPropagation()
                        setEditing({ kind: 'style', target: style })
                      }}
                    />
                    <Trash2
                      size={13}
                      className="text-destructive"
                      onClick={(e) => {
                        e.stopPropagation()
                        void removeBlock('style', style.id)
                      }}
                    />
                  </span>
                )}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setEditing({ kind: 'style', target: null })}>
              <Plus size={14} /> 新建文风预设…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* 技能：多选组合 */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" title="选择写作技能（可组合）">
              <Wrench size={14} /> 技能
              {skillIds.length > 0 ? `（${skillIds.length}）` : ''}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {skills.length === 0 && (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">暂无技能</p>
            )}
            {skills.map((skill) => (
              <DropdownMenuItem key={skill.id} onClick={() => onSkillToggle(skill.id)}>
                {skillIds.includes(skill.id) ? (
                  <Check size={14} className="shrink-0" />
                ) : (
                  <span className="w-[14px] shrink-0" />
                )}
                <span className="truncate" title={skill.description || skill.name}>
                  {skill.name}
                </span>
                {skill.isBuiltin ? (
                  <span className="ml-auto text-xs text-muted-foreground">内置</span>
                ) : (
                  <span className="ml-auto flex shrink-0 items-center gap-1">
                    <Pencil
                      size={13}
                      className="text-muted-foreground"
                      onClick={(e) => {
                        e.stopPropagation()
                        setEditing({ kind: 'skill', target: skill })
                      }}
                    />
                    <Trash2
                      size={13}
                      className="text-destructive"
                      onClick={(e) => {
                        e.stopPropagation()
                        void removeBlock('skill', skill.id)
                      }}
                    />
                  </span>
                )}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setEditing({ kind: 'skill', target: null })}>
              <Plus size={14} /> 新建技能…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {error && <span className="text-xs text-destructive">{error}</span>}
      </div>

      {editing && (
        <PromptBlockDialog
          open
          onOpenChange={(open) => !open && setEditing(null)}
          kind={editing.kind}
          initial={editing.target}
          onSaved={() => void load()}
        />
      )}
    </>
  )
}
