import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipc-channels'
import {
  characterIdSchema,
  createCharacterSchema,
  createWorldSectionSchema,
  expandCharacterSchema,
  expandWorldSectionSchema,
  projectIdSchema,
  saveCharacterSchema,
  saveWorldSectionSchema,
  worldSectionIdSchema
} from '@shared/ipc-schema'
import * as contentRepo from '../db/content.repo'
import { broadcast } from '../utils/events'
import { expandCharacter, expandWorldSection } from '../services/expand'
import { handle } from './shared'

/** 内容设定 IPC：世界观分节与角色人设（共用 contentRepo，变更广播 worldChanged / charactersChanged） */
export function registerContentHandlers(): void {
  // ---------- 世界观 ----------
  handle(IPC_CHANNELS.world.get, projectIdSchema, (projectId) => contentRepo.getWorld(projectId))
  handle(IPC_CHANNELS.world.create, createWorldSectionSchema, (input) => {
    const section = contentRepo.createWorldSection(input)
    broadcast(IPC_EVENTS.worldChanged, { projectId: input.projectId })
    return section
  })
  handle(IPC_CHANNELS.world.save, saveWorldSectionSchema, (input) => {
    const section = contentRepo.saveWorldSection(input)
    broadcast(IPC_EVENTS.worldChanged, { projectId: section.projectId })
    return section
  })
  handle(IPC_CHANNELS.world.remove, worldSectionIdSchema, (id) => {
    const section = contentRepo.getWorldSection(id)
    contentRepo.deleteWorldSection(id)
    broadcast(IPC_EVENTS.worldChanged, { projectId: section.projectId })
  })
  // AI 扩写单条设定：同步等待（体量小），完成后已广播 worldChanged
  handle(IPC_CHANNELS.world.expand, expandWorldSectionSchema, ({ id, instruction }) =>
    expandWorldSection(id, instruction)
  )

  // ---------- 角色 ----------
  handle(IPC_CHANNELS.character.list, projectIdSchema, (projectId) =>
    contentRepo.getCharacters(projectId)
  )
  handle(IPC_CHANNELS.character.create, createCharacterSchema, (input) => {
    const character = contentRepo.createCharacter(input)
    broadcast(IPC_EVENTS.charactersChanged, { projectId: input.projectId })
    return character
  })
  handle(IPC_CHANNELS.character.save, saveCharacterSchema, (input) => {
    const character = contentRepo.saveCharacter(input)
    broadcast(IPC_EVENTS.charactersChanged, { projectId: character.projectId })
    return character
  })
  handle(IPC_CHANNELS.character.remove, characterIdSchema, (id) => {
    const character = contentRepo.getCharacter(id)
    contentRepo.deleteCharacter(id)
    broadcast(IPC_EVENTS.charactersChanged, { projectId: character.projectId })
  })
  // AI 扩写角色人设：完成后已广播 charactersChanged
  handle(IPC_CHANNELS.character.expand, expandCharacterSchema, ({ id, instruction }) =>
    expandCharacter(id, instruction)
  )
}
