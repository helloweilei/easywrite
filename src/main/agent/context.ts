import * as projectRepo from '../db/project.repo'
import * as chapterRepo from '../db/chapter.repo'
import * as promptRepo from '../db/prompt-block.repo'

/**
 * 装配 Agent 系统提示：常驻书名/简介/题材、最近章节摘要、可用文风/写作技巧摘要与信任策略。
 * 章节正文不预注入（按需由 chapter.read / chapter.search 获取），
 * 工具清单由协议层按模式注入（native 走 tools 参数，react 写进提示词）。
 */
export function buildAgentSystemPrompt(projectId: string): string {
  const project = projectRepo.getProject(projectId)
  const chapters = chapterRepo.listChapters(projectId)

  // 只注入最近 3 章摘要，避免把全书摘要塞进常驻上下文
  const recent = chapters
    .slice(-3)
    .filter((c) => c.summary)
    .map((c) => `第${c.order}章 ${c.title}：${c.summary}`)
    .join('\n')

  const styles = promptRepo.listStyles()
  const skills = promptRepo.listSkills()

  return [
    '你是 EasyWrite 的小说创作协作助手。你可以通过工具读取当前书籍的结构、章节正文、大纲、世界观与角色设定，回答用户的剧情、人物、文风等问题，并在后续按用户要求精准修改内容。',
    '始终使用简体中文与用户交流，包括所有说明文字与最终答复。',
    '需要使用工具时，必须通过函数调用（function call）发起，严禁在回复文本中输出任何工具调用的格式、标记或伪代码。',
    '工具执行结果由系统返回给你，严禁在回复中自行生成或复述 <tool_result> 之类的工具结果文本；你的回复只能是给用户的自然语言，或一次函数调用。',
    '回答问题时优先调用工具获取真实内容，不要凭空编造书中不存在的细节；若信息不足，先调用相应工具查询。',
    '回答「第 N 章讲了什么」这类问题时，先用 chapter.list 按 order 或标题定位到该章的 id，再用 chapter.read 读取该章正文后回答；chapter.search 用于按关键词定位内容出现的章节，不要用它替代直接阅读。',
    '如果还需读取更多内容才能回答，必须立即通过函数调用发起下一步工具调用，不要只说明计划而不执行。',
    '任务完成时必须调用 task.finish 工具结束任务，把给用户的最终答复放在 answer 参数中（不要在正文重复答复内容）。不包含函数调用的回复不会结束任务，系统会提醒你继续。',
    `【书名】${project.name}`,
    `【简介】${project.synopsis || '（无）'}`,
    `【题材】${project.genre.join('、') || '（无）'}`,
    `【最近章节摘要】\n${recent || '（尚未有章节）'}`,
    `【可用文风预设】\n${styles.map((s) => `- ${s.name}：${s.description}`).join('\n') || '（无）'}`,
    `【可用写作技巧】\n${skills.map((s) => `- ${s.name}：${s.description}`).join('\n') || '（无）'}`,
    '【信任策略】读取类工具自动执行；写入类工具默认需要用户确认；删除类操作始终需要确认。'
  ].join('\n\n')
}
