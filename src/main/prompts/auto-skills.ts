import { CHARACTER_NAMING_SKILL_PROMPT } from './skill-presets'

/**
 * 自动应用的写作技巧：不依赖用户手动勾选，按任务内容判断是否注入。
 * 目前只有「角色起名」一条——涉及角色（新登场、人设、改名、群像）时才需要，
 * 全文生成里没有角色时不必占用提示词预算。
 */

/** 角色话题触发词：命中即视为任务涉及角色 */
const CHARACTER_TOPIC_KEYWORDS = [
  '角色',
  '人物',
  '人设',
  '主角',
  '配角',
  '反派',
  '群像',
  '起名',
  '取名',
  '命名',
  '名字',
  '姓名',
  '新人',
  '登场',
  '出场',
  '队友',
  '对手',
  '师父',
  '师尊',
  '掌门',
  '长老',
  'Boss',
  'BOSS'
]

/** 文本是否提到角色相关话题（人设、起名、主角等） */
export function mentionsCharacterTopic(text: string): boolean {
  if (!text) return false
  return CHARACTER_TOPIC_KEYWORDS.some((keyword) => text.includes(keyword))
}

/**
 * 是否自动应用「角色起名」技巧：
 * - 生成上下文注入了角色（本章会写到这些人）视为涉及角色；
 * - 任务/指令提到角色话题，或点名了作品里已有角色，也视为涉及角色。
 */
export function shouldApplyCharacterNaming(
  text: string,
  options?: { hasCharacters?: boolean; characterNames?: readonly string[] }
): boolean {
  if (options?.hasCharacters) return true
  if (mentionsCharacterTopic(text)) return true
  const names = options?.characterNames ?? []
  return names.some((name) => name.trim() !== '' && text.includes(name))
}

/**
 * 拼进系统提示的自动技巧片段。
 * prompt 传入数据库里的版本（用户可编辑），缺省时回退内置文案。
 */
export function characterNamingGuidance(prompt?: string | null): string {
  const content = (prompt && prompt.trim()) || CHARACTER_NAMING_SKILL_PROMPT
  return `【自动应用·角色起名】\n${content}`
}
