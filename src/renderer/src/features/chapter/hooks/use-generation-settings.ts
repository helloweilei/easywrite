import { useCallback, useEffect, useState } from 'react'
import type { GenerationOptions } from '@shared/types'
import type { ContextSelection } from '../ContextPanel'

/** 写作技巧选择按项目持久化在本地 */
const STORAGE_KEY_PREFIX = 'easywrite:gen:'

interface PersistedGenerationSettings {
  skillIds: string[]
}

export interface GenerationSettingsController {
  /** 当前勾选的写作技巧 id 列表 */
  skillIds: string[]
  /** 上下文勾选：会话级，不持久化 */
  contextSelection: ContextSelection | null
  setContextSelection: (selection: ContextSelection | null) => void
  toggleSkill: (id: string) => void
  /** 组装随生成请求下发的选项（上下文为 null 表示全部注入） */
  buildOptions: () => GenerationOptions
}

/** 空设置：每次返回新对象，避免多处共享可变引用 */
function emptySettings(): PersistedGenerationSettings {
  return { skillIds: [] }
}

/** 读取某项目上次的技巧选择，缓存损坏时回到默认而不阻塞写作；旧缓存里的文风字段直接忽略 */
function readPersistedSettings(storageKey: string): PersistedGenerationSettings {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return emptySettings()
    const parsed = JSON.parse(raw) as Partial<PersistedGenerationSettings>
    return { skillIds: Array.isArray(parsed.skillIds) ? parsed.skillIds : [] }
  } catch {
    return emptySettings()
  }
}

/**
 * AI 生成精细控制的状态：写作技巧多选（按项目持久化），上下文勾选为会话级。
 * 文风已提升为项目属性（在「项目信息」中设置），不再随生成请求下发。
 */
export function useGenerationSettings(projectId: string | null): GenerationSettingsController {
  const [skillIds, setSkillIds] = useState<string[]>([])
  const [contextSelection, setContextSelection] = useState<ContextSelection | null>(null)

  // 换项目时恢复该项目的选择；上下文勾选不持久化，避免设定删除后留下失效引用
  useEffect(() => {
    if (!projectId) return
    const settings = readPersistedSettings(STORAGE_KEY_PREFIX + projectId)
    setSkillIds(settings.skillIds)
    setContextSelection(null)
  }, [projectId])

  useEffect(() => {
    if (!projectId) return
    localStorage.setItem(STORAGE_KEY_PREFIX + projectId, JSON.stringify({ skillIds }))
  }, [projectId, skillIds])

  const toggleSkill = useCallback((id: string) => {
    setSkillIds((previous) =>
      previous.includes(id) ? previous.filter((skillId) => skillId !== id) : [...previous, id]
    )
  }, [])

  const buildOptions = useCallback(
    (): GenerationOptions => ({
      skillIds,
      context: contextSelection
        ? {
            worldSectionIds: [...contextSelection.worldIds],
            characterIds: [...contextSelection.characterIds],
            includePrevSummary: contextSelection.includeSummary
          }
        : undefined
    }),
    [skillIds, contextSelection]
  )

  return {
    skillIds,
    contextSelection,
    setContextSelection,
    toggleSkill,
    buildOptions
  }
}
