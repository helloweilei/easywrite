import { streamChat } from '../llm/client'
import { getActiveModel } from '../db/model.repo'
import * as projectRepo from '../db/project.repo'
import * as contentRepo from '../db/content.repo'
import { buildWorldExpandMessages, buildCharacterExpandMessages } from '../prompts'
import type { Character, WorldSection } from '@shared/types'

// 扩写走非流式等待式调用（onDelta 不转发）：单条设定体量小，
// 交互上“点击 -> 稍候 -> 整条替换”比流式局部替换更符合卡片式编辑的心智模型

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
    })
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
    })
  })

  const expanded = text.trim()
  if (!expanded) throw new Error('模型未返回有效内容，请重试')
  return contentRepo.saveCharacter({ id: characterId, profile: expanded })
}
