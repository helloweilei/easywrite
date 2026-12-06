import type { ChatMessage } from '../llm/client'
import { CHARACTER_NAMING_SKILL_PROMPT } from './skill-presets'

// 各创作任务的提示词模板。结构化任务（世界观/角色/大纲）要求模型只输出 JSON，正文任务只输出纯文本。

export interface ChapterContext {
  projectName: string
  synopsis: string
  world: string
  characters: string
  chapterTitle: string
  chapterOutline: string
  prevSummary: string
}

/** 从模型输出中提取 JSON（容忍 ```json 代码块与前后多余文字） */
export function extractJSON<T>(text: string): T {
  const cleaned = text.replace(/```(?:json)?/g, '')
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start === -1 || end === -1 || end < start) {
    throw new Error('模型未返回有效的 JSON，请重试')
  }
  // 截断/畸形 JSON 的 SyntaxError 对用户不可读，统一转成可理解的提示
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as T
  } catch {
    throw new Error('模型返回的 JSON 格式有误，请重试')
  }
}

const WRITER_SYSTEM =
  '你是一位经验丰富的网络小说作家，擅长根据大纲写出连贯、生动、有画面感的章节正文。'

/**
 * 组装生成任务的附加指导：项目文风 + 写作技巧，注入系统提示。
 * 各片段独立成段并带小标题，便于模型区分「身份 / 文风 / 技巧」三个层次。
 */
export function composeGuidance(stylePrompt?: string | null, skillPrompts: string[] = []): string {
  const blocks: string[] = []
  if (stylePrompt?.trim()) blocks.push(`【文风要求】\n${stylePrompt.trim()}`)
  const skills = skillPrompts.map((p) => p.trim()).filter(Boolean)
  if (skills.length > 0) {
    blocks.push(`【写作技巧】\n${skills.map((p) => `- ${p}`).join('\n')}`)
  }
  return blocks.join('\n\n')
}

/** 系统提示 = 作家身份 + 可选指导；无指导时退化为原始身份，行为与旧版一致 */
function writerSystem(guidance: string): string {
  return guidance ? `${WRITER_SYSTEM}\n\n${guidance}` : WRITER_SYSTEM
}

function contextBlock(ctx: ChapterContext): string {
  return [
    `【书名】${ctx.projectName}`,
    `【简介】${ctx.synopsis || '（无）'}`,
    `【世界观】\n${ctx.world || '（无）'}`,
    `【主要角色】\n${ctx.characters || '（无）'}`,
    `【前情提要】\n${ctx.prevSummary || '（这是开篇）'}`
  ].join('\n\n')
}

/** 整章生成 */
export function buildChapterMessages(ctx: ChapterContext, guidance = ''): ChatMessage[] {
  return [
    { role: 'system', content: writerSystem(guidance) },
    {
      role: 'user',
      content: `${contextBlock(ctx)}\n\n【本章标题】${ctx.chapterTitle}\n【本章细纲】${ctx.chapterOutline || '（无，依据整体设定自由发挥）'}\n\n请创作本章正文，1500-2500 字，节奏紧凑、对话自然、符合人设与世界观。只输出正文，不要标题、不要解释、不要使用 markdown 标记。`
    }
  ]
}

/** 在已有正文基础上续写 */
export function buildContinueMessages(ctx: ChapterContext, existing: string, guidance = ''): ChatMessage[] {
  return [
    { role: 'system', content: writerSystem(guidance) },
    {
      role: 'user',
      content: `${contextBlock(ctx)}\n\n【本章标题】${ctx.chapterTitle}\n【本章已有正文】\n${existing}\n\n请顺着上文继续写 600-1200 字，保持文风与叙事连贯，不要重复已有内容，不要输出任何解释或标题。`
    }
  ]
}

/** 按指令改写指定文本 */
export function buildRewriteMessages(
  ctx: ChapterContext,
  target: string,
  instruction: string,
  guidance = ''
): ChatMessage[] {
  return [
    { role: 'system', content: writerSystem(guidance) },
    {
      role: 'user',
      content: `${contextBlock(ctx)}\n\n【待改写文本】\n${target}\n\n【改写要求】${instruction}\n\n请输出改写后的文本，只输出结果本身，不要解释、不要包裹引号或 markdown 标记。`
    }
  ]
}

/** 生成世界观设定（JSON） */
export function buildWorldMessages(idea: string): ChatMessage[] {
  return [
    { role: 'system', content: '你是小说世界观设定专家，只输出 JSON，不要任何多余文字。' },
    {
      role: 'user',
      content: `根据以下创意设计世界观设定：\n「${idea}」\n\n输出 JSON：{"sections":[{"title":"分节标题","content":"分节内容"}]}，包含 4-6 个分节（如时代背景、地理、力量体系/规则、势力组织、关键设定等），每个分节内容 100-200 字。`
    }
  ]
}

/** 生成主要角色（JSON）：批量起名最容易套路化，系统提示里常驻「角色起名」原则 */
export function buildCharactersMessages(idea: string, world: string): ChatMessage[] {
  return [
    {
      role: 'system',
      content: ['你是小说角色设计专家，只输出 JSON，不要任何多余文字。', CHARACTER_NAMING_SKILL_PROMPT].join(
        '\n\n'
      )
    },
    {
      role: 'user',
      content: `基于以下创意与世界观，设计主要角色。\n创意：「${idea}」\n世界观：${world}\n\n输出 JSON：{"characters":[{"name":"角色名","profile":"人设描述"}]}，包含 3-5 个角色（含主角与关键配角/反派），人设涵盖外貌、性格、背景、目标与能力，每个 80-150 字。`
    }
  ]
}

/** 生成章节大纲（JSON） */
export function buildOutlineMessages(idea: string, world: string, characters: string): ChatMessage[] {
  return [
    { role: 'system', content: '你是小说大纲规划专家，只输出 JSON，不要任何多余文字。' },
    {
      role: 'user',
      content: `基于以下信息规划章节大纲。\n创意：「${idea}」\n世界观：${world}\n角色：${characters}\n\n输出 JSON：{"chapters":[{"title":"章节标题","content":"本章细纲"}]}，规划 8-12 章，情节有起承转合、节奏递进，每章细纲说明核心事件、冲突与结尾钩子（60-120 字）。`
    }
  ]
}

/** 为新章节规划标题与细纲（JSON）：新建章节时同步生成大纲用 */
export function buildChapterPlanMessages(input: {
  idea: string
  world: string
  characters: string
  existingChapters: string
  /** 用户已指定的标题；空串表示交给 AI 拟定 */
  titleHint: string
}): ChatMessage[] {
  const titleInstruction = input.titleHint
    ? `本章标题已定为「${input.titleHint}」，请围绕它规划。`
    : '请自行拟定本章标题。'
  return [
    { role: 'system', content: '你是小说大纲规划专家，只输出 JSON，不要任何多余文字。' },
    {
      role: 'user',
      content: `基于以下信息，为这本书规划下一章。\n创意：「${input.idea}」\n世界观：${input.world}\n角色：${input.characters}\n已有章节：\n${input.existingChapters}\n\n${titleInstruction}\n\n输出 JSON：{"title":"章节标题","outline":"本章细纲"}，细纲说明核心事件、冲突与结尾钩子（80-150 字），须承接已有章节、不重复已写过的事件。`
    }
  ]
}

// ---------------- 单条扩写（阶段 2：设定精细打磨） ----------------

/** 世界观单条扩写：基于项目设定上下文，就地深化某一条设定 */
export function buildWorldExpandMessages(input: {
  projectName: string
  synopsis: string
  otherSections: string
  title: string
  content: string
  instruction?: string
}): ChatMessage[] {
  const focus = input.instruction ? `\n【扩写侧重】${input.instruction}` : ''
  return [
    { role: 'system', content: '你是小说世界观设定专家。只输出扩写后的设定正文，不要标题、不要解释、不要 markdown 标记。' },
    {
      role: 'user',
      content: `书名：${input.projectName}\n简介：${input.synopsis || '（无）'}\n其他已有设定：\n${input.otherSections || '（无）'}\n\n请扩写以下设定分节，在原有内容基础上补充细节、规则边界、例外与代价，使设定自洽且可用于推动剧情。保留原有要点，扩写到 200-400 字。\n\n【分节标题】${input.title}\n【当前内容】${input.content || '（为空，请从头撰写）'}${focus}`
    }
  ]
}

/** 角色人设扩写：基于世界观与既有角色，深化某个角色 */
export function buildCharacterExpandMessages(input: {
  projectName: string
  synopsis: string
  world: string
  otherCharacters: string
  name: string
  profile: string
  instruction?: string
}): ChatMessage[] {
  const focus = input.instruction ? `\n【扩写侧重】${input.instruction}` : ''
  return [
    { role: 'system', content: '你是小说角色设计专家。只输出扩写后的角色人设正文，不要姓名前缀、不要解释、不要 markdown 标记。' },
    {
      role: 'user',
      content: `书名：${input.projectName}\n简介：${input.synopsis || '（无）'}\n世界观：${input.world || '（无）'}\n其他已有角色：\n${input.otherCharacters || '（无）'}\n\n请扩写以下角色的人设，补充外貌特征、性格矛盾、成长背景、核心动机与说话习惯，注意与其他角色形成差异。保留原有要点，扩写到 150-300 字。\n\n【角色名】${input.name}\n【当前人设】${input.profile || '（为空，请从头撰写）'}${focus}`
    }
  ]
}
