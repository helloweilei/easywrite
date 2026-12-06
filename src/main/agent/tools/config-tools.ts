import { z } from 'zod'
import { registerTool } from '../registry'
import { diffLines } from '../diff'
import { broadcast } from '../../utils/events'
import { IPC_EVENTS } from '@shared/ipc-channels'
import * as projectRepo from '../../db/project.repo'
import * as promptRepo from '../../db/prompt-block.repo'

// 迭代 3 的配置类写工具：项目默认写作技巧与项目文风。
// 二者都是「项目级属性」，不新建技巧/文风本身，只切换项目当前使用的条目；
// 项目默认技巧在生成请求未显式指定技巧时生效（见 services/generation.ts）。

const skillApplySchema = z.object({
  /** 项目默认技巧 id 列表；传空数组表示清空 */
  skillIds: z.array(z.string().min(1)).max(20)
})

const styleSetSchema = z.object({
  /** 文风预设 id；空串表示不指定（使用默认作家口吻） */
  stylePresetId: z.string().max(64)
})

/** 把技巧 id 列表转成可读名称列表，未知 id 直接报错让模型改用正确 id */
function describeSkillIds(skillIds: string[]): string {
  const skills = promptRepo.listSkills()
  const names = skillIds.map((id) => {
    const skill = skills.find((item) => item.id === id)
    if (!skill) throw new Error(`写作技巧不存在：${id}`)
    return skill.name
  })
  return names.length > 0 ? names.map((name) => `· ${name}`).join('\n') : '（不指定技巧）'
}

/** 把文风 id 转成名称；空串表示未指定 */
function describeStyleId(stylePresetId: string): string {
  if (!stylePresetId) return '（不指定文风）'
  const style = promptRepo.listStyles().find((item) => item.id === stylePresetId)
  if (!style) throw new Error(`文风预设不存在：${stylePresetId}`)
  return style.name
}

export function registerConfigTools(): void {
  registerTool({
    name: 'skill.apply',
    description:
      '设置项目默认写作技巧（整组替换）。不传新技巧时就传空数组清空。技巧 id 可通过提示中的可用技巧或 skill 列表获取。',
    inputSchema: skillApplySchema,
    risk: 'write',
    category: 'config',
    preview: async (input, ctx) => {
      const project = projectRepo.getProject(ctx.projectId)
      const before = describeSkillIds(project.skillIds)
      const after = describeSkillIds(input.skillIds)
      return {
        entity: 'skill',
        entityId: project.id,
        label: '项目默认写作技巧',
        before,
        after,
        diff: diffLines(before, after)
      }
    },
    run: async (input, ctx) => {
      const project = projectRepo.getProject(ctx.projectId)
      // 先校验 id 合法再落库，避免把不存在的技巧写进项目
      describeSkillIds(input.skillIds)
      ctx.recordChange({
        entity: 'skill',
        entityId: project.id,
        before: JSON.stringify(project.skillIds),
        after: JSON.stringify(input.skillIds)
      })
      projectRepo.updateProject({ id: project.id, skillIds: input.skillIds })
      broadcast(IPC_EVENTS.skillChanged, { projectId: project.id })
      broadcast(IPC_EVENTS.projectChanged)
      return { projectId: project.id, skillIds: input.skillIds }
    }
  })

  registerTool({
    name: 'style.set',
    description:
      '设置项目统一文风（整本项目生成时注入）。传文风预设 id；传空串表示不指定文风。',
    inputSchema: styleSetSchema,
    risk: 'write',
    category: 'config',
    preview: async (input, ctx) => {
      const project = projectRepo.getProject(ctx.projectId)
      const before = describeStyleId(project.stylePresetId)
      const after = describeStyleId(input.stylePresetId)
      return {
        entity: 'style',
        entityId: project.id,
        label: '项目文风',
        before,
        after,
        diff: diffLines(before, after)
      }
    },
    run: async (input, ctx) => {
      const project = projectRepo.getProject(ctx.projectId)
      describeStyleId(input.stylePresetId)
      ctx.recordChange({
        entity: 'style',
        entityId: project.id,
        before: project.stylePresetId,
        after: input.stylePresetId
      })
      projectRepo.updateProject({ id: project.id, stylePresetId: input.stylePresetId })
      broadcast(IPC_EVENTS.styleChanged, { projectId: project.id })
      broadcast(IPC_EVENTS.projectChanged)
      return { projectId: project.id, stylePresetId: input.stylePresetId }
    }
  })
}
