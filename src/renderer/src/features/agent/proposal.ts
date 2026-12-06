import type { CharacterSeed, ProposalCard, ProposalCharacter, WorldSeed } from '@shared/types'

/**
 * 方案卡的渲染侧解析：主进程把卡片对象存成 JSON 文本（步骤结果 / 工具留痕），
 * 这里做一次宽容解析——字段缺失或类型不符时降级为空值，而不是让历史消息渲染崩掉。
 */

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
}

function toCharacters(value: unknown): ProposalCharacter[] {
  if (!Array.isArray(value)) return []
  return value.reduce<ProposalCharacter[]>((acc, item) => {
    if (!item || typeof item !== 'object') return acc
    const record = item as Record<string, unknown>
    if (typeof record.name !== 'string' || !record.name.trim()) return acc
    const text = (key: string): string => (typeof record[key] === 'string' ? (record[key] as string) : '')
    acc.push({
      name: record.name,
      role: text('role') || '配角',
      motivation: text('motivation'),
      flaw: text('flaw'),
      arc: text('arc')
    })
    return acc
  }, [])
}

/** 角色卡只有 name + profile：定位/动机/缺陷/弧光拼成一段人设文本 */
function formatCharacterProfile(character: ProposalCharacter): string {
  return [
    `定位：${character.role || '配角'}`,
    character.motivation ? `动机：${character.motivation}` : '',
    character.flaw ? `缺陷：${character.flaw}` : '',
    character.arc ? `成长弧光：${character.arc}` : ''
  ]
    .filter(Boolean)
    .join('\n')
}

/** 由规则文本推导分节标题：优先取首个分句，过长时退回序号，保证标题可读 */
function deriveRuleTitle(rule: string, index: number): string {
  const head = rule.split(/[：:，,。；;、]/)[0]?.trim() ?? ''
  return head && head.length <= 16 ? head : `世界观设定 ${index + 1}`
}

/** 方案卡角色 -> 角色种子（「用此方案新建作品」时写入角色卡，同名只保留第一条） */
export function toCharacterSeeds(card: ProposalCard): CharacterSeed[] {
  return card.characters.reduce<CharacterSeed[]>((seeds, character) => {
    const name = character.name.trim()
    if (!name || seeds.some((seed) => seed.name === name)) return seeds
    seeds.push({ name, profile: formatCharacterProfile(character) })
    return seeds
  }, [])
}

/** 世界观规则 -> 世界观分节（一条规则一节，标题取规则首句） */
export function toWorldSeeds(card: ProposalCard): WorldSeed[] {
  return card.worldRules.reduce<WorldSeed[]>((seeds, rule) => {
    const content = rule.trim()
    if (!content) return seeds
    seeds.push({ title: deriveRuleTitle(content, seeds.length), content })
    return seeds
  }, [])
}

/** 解析方案卡 JSON；结构不可用时返回 null（调用方退化成普通工具卡片） */
export function parseProposalCard(payload: string | null | undefined): ProposalCard | null {
  if (!payload) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(payload)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const record = parsed as Record<string, unknown>
  const titleCandidates = toStringArray(record.titleCandidates)
  // 书名候选是卡片的必要信息：没有它就不当作方案卡渲染
  if (titleCandidates.length === 0) return null

  return {
    titleCandidates,
    genre: toStringArray(record.genre),
    logline: typeof record.logline === 'string' ? record.logline : '',
    targetWords: typeof record.targetWords === 'number' && record.targetWords > 0 ? record.targetWords : 0,
    styleName: typeof record.styleName === 'string' ? record.styleName : '',
    hook: typeof record.hook === 'string' ? record.hook : '',
    characters: toCharacters(record.characters),
    worldRules: toStringArray(record.worldRules)
  }
}
