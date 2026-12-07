import { streamChat } from '../llm/client'
import { getActiveModel } from '../db/model.repo'
import * as projectRepo from '../db/project.repo'
import * as contentRepo from '../db/content.repo'
import { buildWorldExpandMessages, buildCharacterExpandMessages } from '../prompts'
import { broadcast } from '../utils/events'
import { IPC_EVENTS } from '@shared/ipc-channels'
import type { DraftScope } from '@shared/types'
import type { Character, WorldSection } from '@shared/types'

/**
 * 扩写是「整段替换」语义：流式增量只用于进度展示（卡片里实时滚动显示），
 * 最终仍以完整文本一次性落库，避免半截内容写进数据库。
 */
function broadcastDraftDelta(scope: DraftScope, targetId: string, delta: string): void {
  if (!delta) return
  broadcast(IPC_EVENTS.draftDelta, { scope, targetId, delta })
}

/**
 * AI 扩写单条世界观设定：基于项目简介与其他分节上下文就地深化，
 * 成功后直接落库并广播 worldChanged（复用现有事件驱动刷新）。
 */
export async function expandWorldSection(
  sectionId: string,
  instruction?: string
): Promise<WorldSection> {
  const section = contentRepo.getWorldSection(sectionId)
  const project = projectRepo.getProject(section.projectId)

  const otherSections = contentRepo
    .getWorld(section.projectId)
    .filter((w) => w.id !== sectionId)
    .map((w) => `## ${w.title}\n${w.content}`)
    .join('\n\n')

  const text = await streamChat({
    ...getActiveModel(),
    messages: buildWorldExpandMessages({
      projectName: project.name,
      synopsis: project.synopsis,
      otherSections,
      title: section.title,
      content: section.content,
      instruction
    }),
    onDelta: (delta) => broadcastDraftDelta('world', sectionId, delta)
  })

  const expanded = text.trim()
  if (!expanded) throw new Error('模型未返回有效内容，请重试')
  return contentRepo.saveWorldSection({ id: sectionId, content: expanded })
}

/** AI 扩写角色人设：基于世界观与其他角色做差异化深化，成功后落库并广播 charactersChanged */
export async function expandCharacter(
  characterId: string,
  instruction?: string
): Promise<Character> {
  const character = contentRepo.getCharacter(characterId)
  const project = projectRepo.getProject(character.projectId)

  const world = contentRepo
    .getWorld(character.projectId)
    .map((w) => `## ${w.title}\n${w.content}`)
    .join('\n\n')
  const otherCharacters = contentRepo
    .getCharacters(character.projectId)
    .filter((c) => c.id !== characterId)
    .map((c) => `${c.name}：${c.profile}`)
    .join('\n')

  const text = await streamChat({
    ...getActiveModel(),
    messages: buildCharacterExpandMessages({
      projectName: project.name,
      synopsis: project.synopsis,
      world,
      otherCharacters,
      name: character.name,
      profile: character.profile,
      instruction
    }),
    onDelta: (delta) => broadcastDraftDelta('character', characterId, delta)
  })

  const expanded = text.trim()
  if (!expanded) throw new Error('模型未返回有效内容，请重试')
  return contentRepo.saveCharacter({ id: characterId, profile: expanded })
}
