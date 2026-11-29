import { useCallback, useEffect, useState } from 'react'
import type { GenerationOptions } from '@shared/types'
import type { ContextSelection } from '../ContextPanel'

/** 文风/技能按项目持久化在本地 */
const STORAGE_KEY_PREFIX = 'easywrite:gen:'

interface PersistedGenerationSettings {
  stylePresetId: string | null
  skillIds: string[]
}

export interface GenerationSettingsController {
  /** 当前选中的文风预设 id；null = 不指定（默认作家口吻） */
  stylePresetId: string | null
  skillIds: string[]
  /** 上下文勾选：会话级，不持久化 */
  contextSelection: ContextSelection | null
  setStylePresetId: (id: string | null) => void
  setContextSelection: (selection: ContextSelection | null) => void
  toggleSkill: (id: string) => void
  /** 组装随生成请求下发的选项（上下文为 null 表示全部注入） */
  buildOptions: () => GenerationOptions
}

/** 空设置：每次返回新对象，避免多处共享可变引用 */
function emptySettings(): PersistedGenerationSettings {
  return { stylePresetId: null, skillIds: [] }
}

/** 读取某项目上次的文风/技能选择，缓存损坏时回到默认而不阻塞写作 */
function readPersistedSettings(storageKey: string): PersistedGenerationSettings {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return emptySettings()
    const parsed = JSON.parse(raw) as Partial<PersistedGenerationSettings>
    return {
      stylePresetId: parsed.stylePresetId ?? null,
      skillIds: Array.isArray(parsed.skillIds) ? parsed.skillIds : []
    }
  } catch {
    return emptySettings()
  }
}

/**
 * AI 生成精细控制的状态：文风预设 + 写作技能（按项目持久化），上下文勾选为会话级。
 * 选择结果由 buildOptions 拼成 GenerationOptions，避免各调用点重复拼装。
 */
export function useGenerationSettings(projectId: string | null): GenerationSettingsController {
  const [stylePresetId, setStylePresetId] = useState<string | null>(null)
  const [skillIds, setSkillIds] = useState<string[]>([])
  const [contextSelection, setContextSelection] = useState<ContextSelection | null>(null)

  // 换项目时恢复该项目的选择；上下文勾选不持久化，避免设定删除后留下失效引用
  useEffect(() => {
    if (!projectId) return
    const settings = readPersistedSettings(STORAGE_KEY_PREFIX + projectId)
    setStylePresetId(settings.stylePresetId)
    setSkillIds(settings.skillIds)
    setContextSelection(null)
  }, [projectId])

  useEffect(() => {
    if (!projectId) return
    localStorage.setItem(STORAGE_KEY_PREFIX + projectId, JSON.stringify({ stylePresetId, skillIds }))
  }, [projectId, stylePresetId, skillIds])

  const toggleSkill = useCallback((id: string) => {
    setSkillIds((previous) =>
      previous.includes(id) ? previous.filter((skillId) => skillId !== id) : [...previous, id]
    )
  }, [])

  const buildOptions = useCallback(
    (): GenerationOptions => ({
      stylePresetId,
      skillIds,
      context: contextSelection
        ? {
            worldSectionIds: [...contextSelection.worldIds],
            characterIds: [...contextSelection.characterIds],
            includePrevSummary: contextSelection.includeSummary
          }
        : undefined
    }),
    [stylePresetId, skillIds, contextSelection]
  )

  return {
    stylePresetId,
    skillIds,
    contextSelection,
    setStylePresetId,
    setContextSelection,
    toggleSkill,
    buildOptions
  }
}
