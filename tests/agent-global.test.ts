import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { PROPOSAL_TOOL_NAME } from '../src/shared/types'
import { CHOICE_TOOL_NAME } from '../src/shared/choice'
import { agentConversationsSchema, agentSendSchema } from '../src/shared/ipc-schema'
import {
  buildToolDefinitions,
  getTool,
  isToolAvailable,
  registerTool
} from '../src/main/agent/registry'
import {
  normalizeProposalCard,
  proposalCardSchema,
  registerProposalTool
} from '../src/main/agent/tools/proposal-tool'
import { registerChoiceTool } from '../src/main/agent/tools/choice-tool'

const PROJECT_ID = '11111111-1111-4111-8111-111111111111'
/** 测试替身：模拟一个未声明可用域的业务工具（默认应只在项目域可见） */
const PROJECT_ONLY_TOOL = 'test.project_only'
/** 测试替身：写工具，用于验证 Ask 只读模式的过滤 */
const WRITE_ONLY_TOOL = 'test.write_only'

describe('agentSendSchema 会话域', () => {
  it('全局域不需要 projectId', () => {
    const parsed = agentSendSchema.safeParse({ scope: 'global', goal: '帮我起个点子' })
    expect(parsed.success).toBe(true)
  })

  it('缺省 scope 视为项目域，缺少 projectId 时校验失败', () => {
    expect(agentSendSchema.safeParse({ goal: '把第三章改得更紧张' }).success).toBe(false)
    expect(
      agentSendSchema.safeParse({ scope: 'project', projectId: PROJECT_ID, goal: '改稿' }).success
    ).toBe(true)
  })
})

describe('agentConversationsSchema 会话域', () => {
  it('全局会话列表无需 projectId，项目列表必须带', () => {
    expect(agentConversationsSchema.safeParse({ scope: 'global' }).success).toBe(true)
    expect(agentConversationsSchema.safeParse({ scope: 'project' }).success).toBe(false)
    expect(agentConversationsSchema.safeParse({ scope: 'project', projectId: PROJECT_ID }).success).toBe(
      true
    )
  })
})

describe('工具域隔离', () => {
  // 模块级注册一次，保证后续用例看到方案卡工具、选项选择工具与一个项目域替身工具
  registerProposalTool()
  registerChoiceTool()
  registerTool({
    name: PROJECT_ONLY_TOOL,
    description: '测试替身：项目域工具',
    inputSchema: z.object({}),
    risk: 'read',
    category: 'read',
    run: async () => null
  })

  it('方案卡只对 global 域可见，选项选择工具两个域都可用', () => {
    expect(getTool(PROPOSAL_TOOL_NAME, 'global')).toBeDefined()
    expect(getTool(PROPOSAL_TOOL_NAME, 'project')).toBeUndefined()
    expect(getTool(CHOICE_TOOL_NAME, 'global')).toBeDefined()
    expect(getTool(CHOICE_TOOL_NAME, 'project')).toBeDefined()
  })

  it('全局域的工具清单只有方案卡与选项选择工具，不含任何读写作品的业务工具', () => {
    const names = buildToolDefinitions('global').map((item) => item.function.name)
    expect(names).toHaveLength(2)
    expect(names).toContain(PROPOSAL_TOOL_NAME)
    expect(names).toContain(CHOICE_TOOL_NAME)
  })

  it('项目域的工具清单不含方案卡', () => {
    const names = buildToolDefinitions('project').map((item) => item.function.name)
    expect(names).toContain(PROJECT_ONLY_TOOL)
    expect(names).not.toContain(PROPOSAL_TOOL_NAME)
  })

  it('未声明可用域的业务工具默认仅项目域可用', () => {
    const tool = getTool(PROJECT_ONLY_TOOL)
    expect(tool).toBeDefined()
    if (tool) {
      expect(isToolAvailable(tool, 'project')).toBe(true)
      expect(isToolAvailable(tool, 'global')).toBe(false)
    }
  })
})

describe('Ask 只读模式', () => {
  // 只读模式的关键契约：写/删除工具既不下发给模型，按名字也取不到（执行时必然失败）
  registerTool({
    name: WRITE_ONLY_TOOL,
    description: '测试替身：写工具',
    inputSchema: z.object({}),
    risk: 'write',
    category: 'write',
    run: async () => null
  })

  it('只读模式只下发读工具', () => {
    const names = buildToolDefinitions('project', { readOnly: true }).map(
      (item) => item.function.name
    )
    expect(names).toContain(PROJECT_ONLY_TOOL)
    expect(names).not.toContain(WRITE_ONLY_TOOL)
    // 全局域的方案卡与选项选择都是 read，Ask 模式下仍然可用
    expect(buildToolDefinitions('global', { readOnly: true })).toHaveLength(2)
  })

  it('只读模式下按名字也取不到写工具', () => {
    expect(getTool(WRITE_ONLY_TOOL, 'project')).toBeDefined()
    expect(getTool(WRITE_ONLY_TOOL, 'project', { readOnly: true })).toBeUndefined()
    expect(getTool(PROJECT_ONLY_TOOL, 'project', { readOnly: true })).toBeDefined()
  })

  it('下发 mode 缺省为 craft，可显式 ask', () => {
    expect(agentSendSchema.parse({ scope: 'global', goal: '聊聊这本书' }).mode).toBe('craft')
    expect(agentSendSchema.parse({ scope: 'global', goal: '聊聊这本书', mode: 'ask' }).mode).toBe(
      'ask'
    )
  })
})

describe('方案卡规范化', () => {
  it('书名与题材去重、角色定位补默认值', () => {
    const input = proposalCardSchema.parse({
      titleCandidates: [' 荒野食堂 ', '荒野食堂', '余粮'],
      genre: ['末世', '末世', '种田'],
      targetWords: 1_200_000,
      characters: [{ name: '陈默' }]
    })
    const card = normalizeProposalCard(input)

    expect(card.titleCandidates).toEqual(['荒野食堂', '余粮'])
    expect(card.genre).toEqual(['末世', '种田'])
    expect(card.targetWords).toBe(1_200_000)
    expect(card.characters).toEqual([
      { name: '陈默', role: '配角', motivation: '', flaw: '', arc: '' }
    ])
    // 可选字段缺省时补空值，界面无需到处判空
    expect(card.logline).toBe('')
    expect(card.hook).toBe('')
    expect(card.worldRules).toEqual([])
  })

  it('拒绝空书名候选与超量候选', () => {
    expect(proposalCardSchema.safeParse({ titleCandidates: [] }).success).toBe(false)
    const tooMany = Array.from({ length: 6 }, (_, index) => `书名${index}`)
    expect(proposalCardSchema.safeParse({ titleCandidates: tooMany }).success).toBe(false)
  })
})
