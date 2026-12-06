import { describe, expect, it } from 'vitest'
import {
  characterNamingGuidance,
  mentionsCharacterTopic,
  shouldApplyCharacterNaming
} from '../src/main/prompts/auto-skills'
import {
  CHARACTER_NAMING_SKILL_ID,
  CHARACTER_NAMING_SKILL_PROMPT
} from '../src/main/prompts/skill-presets'
import { toCharacterSeeds, toWorldSeeds } from '../src/renderer/src/features/agent/proposal'
import type { ProposalCard } from '../src/shared/types'

describe('角色话题判定', () => {
  it('人设/起名类需求视为涉及角色', () => {
    expect(mentionsCharacterTopic('帮我设计一个主角和对手')).toBe(true)
    expect(mentionsCharacterTopic('给这个反派起个名字')).toBe(true)
    expect(mentionsCharacterTopic('群像怎么写才不散')).toBe(true)
  })

  it('纯改稿/结构类需求不触发', () => {
    expect(mentionsCharacterTopic('把第三章改得更紧张')).toBe(false)
    expect(mentionsCharacterTopic('调整一下大纲节奏')).toBe(false)
    expect(mentionsCharacterTopic('')).toBe(false)
  })

  it('上下文含角色或点名了已有角色时自动应用', () => {
    expect(shouldApplyCharacterNaming('', { hasCharacters: true })).toBe(true)
    expect(shouldApplyCharacterNaming('把江晚的戏份加重', { characterNames: ['江晚'] })).toBe(true)
    expect(shouldApplyCharacterNaming('', {})).toBe(false)
    // 空名字不能误命中（text.includes('') 恒为 true）
    expect(shouldApplyCharacterNaming('随便聊聊', { characterNames: ['', '  '] })).toBe(false)
  })

  it('指导片段使用内置文案，也允许传入数据库里被编辑过的版本', () => {
    const fallback = characterNamingGuidance()
    expect(fallback).toContain('角色起名')
    expect(fallback).toContain('江晚')
    expect(characterNamingGuidance('自定义起名要求')).toContain('自定义起名要求')
    expect(characterNamingGuidance('')).toContain(CHARACTER_NAMING_SKILL_PROMPT.slice(0, 10))
  })

  it('技巧 id 是合法 uuid（内置技巧排序与编辑都依赖它）', () => {
    expect(CHARACTER_NAMING_SKILL_ID).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    )
  })
})

describe('方案卡种子转换', () => {
  const card: ProposalCard = {
    titleCandidates: ['劫台数数'],
    genre: ['仙侠'],
    logline: '一句话简介',
    targetWords: 1_000_000,
    styleName: '爽感强节奏',
    hook: '开篇示例',
    characters: [
      { name: '陈默', role: '主角', motivation: '找回妹妹', flaw: '迟钝', arc: '从冷漠到担责' },
      { name: '陈默', role: '重复项', motivation: '', flaw: '', arc: '' }
    ],
    worldRules: ['天劫可转让：只要有人自愿署名，雷就劈在署名者身上', '每挨一道雷，身上会留下雷纹']
  }

  it('角色转成人设文本，同名只保留第一条', () => {
    expect(toCharacterSeeds(card)).toEqual([
      {
        name: '陈默',
        profile: '定位：主角\n动机：找回妹妹\n缺陷：迟钝\n成长弧光：从冷漠到担责'
      }
    ])
  })

  it('世界观规则转成以首句为标题的分节', () => {
    expect(toWorldSeeds(card)).toEqual([
      { title: '天劫可转让', content: '天劫可转让：只要有人自愿署名，雷就劈在署名者身上' },
      { title: '每挨一道雷', content: '每挨一道雷，身上会留下雷纹' }
    ])
  })

  it('空角色名与空规则被丢弃', () => {
    const empty: ProposalCard = { ...card, characters: [{ name: '  ', role: '', motivation: '', flaw: '', arc: '' }], worldRules: ['   '] }
    expect(toCharacterSeeds(empty)).toEqual([])
    expect(toWorldSeeds(empty)).toEqual([])
  })
})
