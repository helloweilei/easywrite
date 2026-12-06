import { z } from 'zod'
import { PROPOSAL_TOOL_NAME, type ProposalCard } from '@shared/types'
import { registerTool } from '../registry'

/**
 * 全局向导唯一的工具：产出「作品方案卡」。
 * 它不读写数据库，只是把模型的建议规范化成结构化数据回传给界面渲染成卡片，
 * 因此风险等级为 read，且只注册到 global 域（项目会话看不到它）。
 *
 * 入参全部可选（除书名候选）：模型常常只给部分字段，缺省值在 normalizeProposalCard 里补齐，
 * 这样 zod schema 的输入/输出类型一致，便于直接作为工具契约使用。
 */

const proposalCharacterSchema = z.object({
  name: z.string().trim().min(1).max(20),
  /** 定位：主角 / 对手 / 关键配角 */
  role: z.string().trim().max(20).optional(),
  motivation: z.string().trim().max(200).optional(),
  flaw: z.string().trim().max(200).optional(),
  arc: z.string().trim().max(200).optional()
})

export const proposalCardSchema = z.object({
  /** 书名候选：界面会渲染成可点选的列表 */
  titleCandidates: z.array(z.string().trim().min(1).max(40)).min(1).max(5),
  genre: z.array(z.string().trim().min(1).max(20)).max(8).optional(),
  /** 一句话简介 */
  logline: z.string().trim().max(300).optional(),
  /** 建议目标字数；0 表示未给出建议 */
  targetWords: z.number().int().min(0).max(100_000_000).optional(),
  /** 建议文风（自由文本，由用户在新建立表单里对应到具体文风预设） */
  styleName: z.string().trim().max(40).optional(),
  /** 开篇钩子：一段场景示例 */
  hook: z.string().trim().max(600).optional(),
  characters: z.array(proposalCharacterSchema).max(6).optional(),
  worldRules: z.array(z.string().trim().max(200)).max(8).optional()
})

export type ProposalCardInput = z.infer<typeof proposalCardSchema>

/** 去重并过滤空字符串，保持原顺序（书名候选重复会让卡片显得敷衍） */
function dedupeText(values: readonly string[]): string[] {
  const seen = new Set<string>()
  return values.reduce<string[]>((acc, value) => {
    const text = value.trim()
    if (text && !seen.has(text)) {
      seen.add(text)
      acc.push(text)
    }
    return acc
  }, [])
}

/** 把校验后的入参规范成界面可直接渲染的方案卡（纯函数，便于单测） */
export function normalizeProposalCard(input: ProposalCardInput): ProposalCard {
  return {
    titleCandidates: dedupeText(input.titleCandidates),
    genre: dedupeText(input.genre ?? []),
    logline: (input.logline ?? '').trim(),
    targetWords: input.targetWords ?? 0,
    styleName: (input.styleName ?? '').trim(),
    hook: (input.hook ?? '').trim(),
    characters: (input.characters ?? []).map((character) => ({
      name: character.name.trim(),
      role: (character.role ?? '').trim() || '配角',
      motivation: (character.motivation ?? '').trim(),
      flaw: (character.flaw ?? '').trim(),
      arc: (character.arc ?? '').trim()
    })),
    worldRules: dedupeText(input.worldRules ?? [])
  }
}

/** 注册方案卡工具（模块只执行一次，重复注册会抛错以便尽早暴露问题） */
export function registerProposalTool(): void {
  registerTool<ProposalCardInput>({
    name: PROPOSAL_TOOL_NAME,
    description:
      '把已经聊清楚的作品构想整理成「作品方案卡」交给界面展示（书名候选、题材、一句话简介、目标字数、建议文风、开篇钩子，可选角色种子与世界观规则）。用户确认后由界面的「新建作品」表单落库，本工具不写数据库。信息足够后调用一次即可，不要重复调用。',
    inputSchema: proposalCardSchema,
    risk: 'read',
    category: 'config',
    availableIn: ['global'],
    run: async (input) => normalizeProposalCard(input)
  })
}
