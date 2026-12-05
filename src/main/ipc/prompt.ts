import { z } from 'zod'
import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipc-channels'
import { saveSkillSchema, saveStylePresetSchema, skillIdSchema, stylePresetIdSchema } from '@shared/ipc-schema'
import * as promptRepo from '../db/prompt-block.repo'
import { broadcast } from '../utils/events'
import { handle } from './shared'

/** 提示词素材 IPC：文风预设与写作技能（共用 prompt-block.repo） */
export function registerPromptHandlers(): void {
  handle(IPC_CHANNELS.style.list, z.undefined(), () => promptRepo.listStyles())
  handle(IPC_CHANNELS.style.save, saveStylePresetSchema, (input) => {
    const style = promptRepo.saveStyle(input)
    broadcast(IPC_EVENTS.styleChanged)
    return style
  })
  handle(IPC_CHANNELS.style.remove, stylePresetIdSchema, (id) => {
    promptRepo.deleteStyle(id)
    broadcast(IPC_EVENTS.styleChanged)
  })

  handle(IPC_CHANNELS.skill.list, z.undefined(), () => promptRepo.listSkills())
  handle(IPC_CHANNELS.skill.save, saveSkillSchema, (input) => {
    const skill = promptRepo.saveSkill(input)
    broadcast(IPC_EVENTS.skillChanged)
    return skill
  })
  handle(IPC_CHANNELS.skill.remove, skillIdSchema, (id) => {
    promptRepo.deleteSkill(id)
    broadcast(IPC_EVENTS.skillChanged)
  })
}
