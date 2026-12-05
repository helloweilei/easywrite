import { BrowserWindow, ipcMain, IpcMainInvokeEvent } from 'electron'
import { z, type ZodTypeAny } from 'zod'
import { broadcast } from '../utils/events'
import * as projectRepo from '../db/project.repo'
import * as chapterRepo from '../db/chapter.repo'
import * as outlineRepo from '../db/outline.repo'
import * as modelRepo from '../db/model.repo'
import * as contentRepo from '../db/content.repo'
import {
  chapterActionSchema,
  chapterIdSchema,
  characterIdSchema,
  createChapterSchema,
  createChapterWithOutlineSchema,
  createCharacterSchema,
  createOutlineNodeSchema,
  createProjectSchema,
  createWorldSectionSchema,
  expandCharacterSchema,
  expandWorldSectionSchema,
  exportBookSchema,
  exportChapterSchema,
  importChaptersSchema,
  contextPreviewSchema,
  modelIdSchema,
  moveOutlineSchema,
  outlineCreateChapterSchema,
  outlineNodeIdSchema,
  pipelineRunSchema,
  projectIdSchema,
  restoreChapterVersionSchema,
  reorderOutlineSchema,
  rewriteSchema,
  saveChapterSchema,
  saveChapterVersionSchema,
  saveCharacterSchema,
  saveModelSchema,
  saveOutlineNodeSchema,
  saveSkillSchema,
  saveStylePresetSchema,
  skillIdSchema,
  stylePresetIdSchema,
  saveWorldSectionSchema,
  updateProjectSchema,
  worldSectionIdSchema
} from '@shared/ipc-schema'
import { IPC_CHANNELS, IPC_EVENTS, type IpcChannel } from '@shared/ipc-channels'
import { toUserMessage } from '../utils/errors'
import {
  continueChapter,
  createChapterFromOutline,
  generateChapter,
  rewriteChapter,
  stopGeneration
} from '../services/generation'
import { generateOutlineOnly, runPipeline, stopPipeline } from '../pipeline/auto'
import { createChapterWithOutline } from '../services/chapter-plan'
import { linkChaptersByTitle } from '../services/outline-link'
import { testConnection } from '../llm/client'
import { expandCharacter, expandWorldSection } from '../services/expand'
import { getContextPreview } from '../services/context'
import { pickCoverImage } from '../services/cover'
import { exportBook, exportChapter, importChapters } from '../services/bookio'
import * as versionRepo from '../db/chapter-version.repo'
import * as promptRepo from '../db/prompt-block.repo'
import * as agentRepo from '../db/agent.repo'
import { confirmAgentStep, runAgentTask, stopAgentTask } from '../agent/runtime'
import { registerReadTools } from '../agent/tools/read-tools'
import { registerWriteTools } from '../agent/tools/write-tools'
import {
  agentConfirmSchema,
  agentConversationsSchema,
  agentMessagesSchema,
  agentSendSchema,
  agentStopSchema,
  agentTaskSchema,
  menuPopupSchema,
  titleBarThemeSchema
} from '@shared/ipc-schema'
import { applyTitleBarTheme, popupAppMenu } from '../utils/app-menu'
import type { IpcResult } from '@shared/types'

/**
 * 统一 IPC 注册封装：zod 校验入参 + 统一返回 IpcResult。
 * 任何异常都在这里转为可读错误，渲染进程不会拿到未处理的异常堆栈。
 */
function handle<TSchema extends ZodTypeAny>(
  channel: IpcChannel,
  schema: TSchema,
  handler: (input: z.infer<TSchema>, event?: IpcMainInvokeEvent) => unknown | Promise<unknown>
): void {
  ipcMain.handle(channel, async (_event, raw): Promise<IpcResult<unknown>> => {
    try {
      const input = schema.parse(raw)
      const data = await handler(input,  _event)
      return { ok: true, data }
    } catch (err) {
      // 原始错误（含堆栈 / SQLite 错误码）落日志，返回给渲染进程的是可读中文文案
      console.error(`[ipc:${channel}] 执行失败`, err)
      return { ok: false, error: toUserMessage(err) }
    }
  })
}

export function registerIpcHandlers(): void {
  // Agent 工具注册（幂等）：读工具（迭代 1）+ 写工具（迭代 2）
  registerReadTools()
  registerWriteTools()

  // ---------- 项目 ----------
  handle(IPC_CHANNELS.project.list, z.undefined(), () => projectRepo.listProjects())
  handle(IPC_CHANNELS.project.get, projectIdSchema, (id) => projectRepo.getProject(id))
  handle(IPC_CHANNELS.project.create, createProjectSchema, (input) => {
    const project = projectRepo.createProject(input)
    broadcast(IPC_EVENTS.projectChanged)
    return project
  })
  handle(IPC_CHANNELS.project.update, updateProjectSchema, (input) => {
    const project = projectRepo.updateProject(input)
    broadcast(IPC_EVENTS.projectChanged)
    return project
  })
  handle(IPC_CHANNELS.project.pickCover, z.undefined(), () => pickCoverImage())
  handle(IPC_CHANNELS.project.delete, projectIdSchema, (id) => {
    projectRepo.deleteProject(id)
    broadcast(IPC_EVENTS.projectChanged)
  })

  // ---------- 模型配置 ----------
  handle(IPC_CHANNELS.model.list, z.undefined(), () => modelRepo.listModels())
  handle(IPC_CHANNELS.model.save, saveModelSchema, (input) => modelRepo.saveModel(input))
  handle(IPC_CHANNELS.model.setDefault, modelIdSchema, (id) => modelRepo.setDefaultModel(id))
  handle(IPC_CHANNELS.model.remove, modelIdSchema, (id) => modelRepo.deleteModel(id))
  handle(IPC_CHANNELS.model.test, modelIdSchema, (id) => testConnection(modelRepo.getModelForTest(id)))

  // ---------- 章节 ----------
  handle(IPC_CHANNELS.chapter.list, projectIdSchema, (projectId) => chapterRepo.listChapters(projectId))
  handle(IPC_CHANNELS.chapter.get, chapterIdSchema, (id) => chapterRepo.getChapter(id))
  handle(IPC_CHANNELS.chapter.create, createChapterSchema, (input) => {
    const chapter = chapterRepo.createChapter(input)
    broadcast(IPC_EVENTS.chapterChanged, { chapterId: chapter.id })
    return chapter
  })
  // 新建章节并可同步生成大纲（AI 一键生成的第一步）：建章与细纲一起落库
  handle(IPC_CHANNELS.chapter.createWithOutline, createChapterWithOutlineSchema, ({ projectId, title }) =>
    createChapterWithOutline(projectId, title)
  )
  handle(IPC_CHANNELS.chapter.save, saveChapterSchema, (input) => chapterRepo.saveChapter(input))
  handle(IPC_CHANNELS.chapter.remove, chapterIdSchema, (id) => {
    chapterRepo.deleteChapter(id)
    // 章节删除后必须解绑大纲节点，否则大纲页会残留指向已删章节的「前往章节」
    for (const projectId of outlineRepo.unlinkChapter(id)) {
      broadcast(IPC_EVENTS.outlineChanged, { projectId })
    }
    broadcast(IPC_EVENTS.chapterChanged, { chapterId: id })
  })

  // 生成/续写/改写：后台流式执行，立即返回；结果通过 chapter:* 事件推送
  handle(IPC_CHANNELS.chapter.generate, chapterActionSchema, ({ projectId, chapterId, options }) => {
    void generateChapter(projectId, chapterId, options).catch(() => {})
  })
  handle(IPC_CHANNELS.chapter.continue, chapterActionSchema, ({ projectId, chapterId, options }) => {
    void continueChapter(projectId, chapterId, options).catch(() => {})
  })
  handle(IPC_CHANNELS.chapter.rewrite, rewriteSchema, ({ projectId, chapterId, instruction, selectionRange, options }) => {
    void rewriteChapter(projectId, chapterId, instruction, options, selectionRange).catch(() => {})
  })
  handle(IPC_CHANNELS.chapter.stop, chapterIdSchema, (chapterId) => stopGeneration(chapterId))

  // ---------- 章节版本历史 ----------
  handle(IPC_CHANNELS.chapter.versions, chapterIdSchema, (chapterId) =>
    versionRepo.listVersions(chapterId)
  )
  handle(IPC_CHANNELS.chapter.saveVersion, saveChapterVersionSchema, ({ chapterId, source }) => {
    const version = versionRepo.createVersion(chapterId, source ?? 'manual')
    broadcast(IPC_EVENTS.chapterChanged, { chapterId })
    return version
  })
  handle(IPC_CHANNELS.chapter.restoreVersion, restoreChapterVersionSchema, ({ versionId }) => {
    const chapter = versionRepo.restoreVersion(versionId)
    broadcast(IPC_EVENTS.chapterChanged, { chapterId: chapter.id })
    return chapter
  })

  // ---------- 大纲 ----------
  handle(IPC_CHANNELS.outline.get, projectIdSchema, (projectId) => {
    // 打开大纲前补齐「章节 ↔ 大纲节点」关联：手动/流水线建的章节不会自动写关联，
    // 缺这一步会让已有正文的章节在大纲页仍显示「创建章节」
    linkChaptersByTitle(projectId)
    return outlineRepo.getOutline(projectId)
  })
  handle(IPC_CHANNELS.outline.generate, projectIdSchema, async (projectId) => {
    await generateOutlineOnly(projectId)
  })
  handle(IPC_CHANNELS.outline.create, createOutlineNodeSchema, (input) => {
    const node = outlineRepo.createOutlineNode(input)
    broadcast(IPC_EVENTS.outlineChanged, { projectId: input.projectId })
    return node
  })
  handle(IPC_CHANNELS.outline.save, saveOutlineNodeSchema, (input) => {
    const node = outlineRepo.saveOutlineNode(input)
    broadcast(IPC_EVENTS.outlineChanged, { projectId: node.projectId })
    return node
  })
  handle(IPC_CHANNELS.outline.remove, outlineNodeIdSchema, (id) => {
    const node = outlineRepo.getOutlineNode(id)
    outlineRepo.deleteOutlineNode(id)
    broadcast(IPC_EVENTS.outlineChanged, { projectId: node.projectId })
  })
  handle(IPC_CHANNELS.outline.reorder, reorderOutlineSchema, ({ projectId, orderedIds }) => {
    outlineRepo.reorderOutline(projectId, orderedIds)
    broadcast(IPC_EVENTS.outlineChanged, { projectId })
  })
  handle(IPC_CHANNELS.outline.createChapter, outlineCreateChapterSchema, ({ projectId, nodeId }) =>
    createChapterFromOutline(projectId, nodeId)
  )
  // 拖拽排序：移动节点到新父节点下的指定下标
  handle(IPC_CHANNELS.outline.move, moveOutlineSchema, (input) => {
    const node = outlineRepo.moveOutlineNode(input)
    broadcast(IPC_EVENTS.outlineChanged, { projectId: node.projectId })
    return node
  })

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

  // ---------- 文风预设 / 写作技能 ----------
  handle(IPC_CHANNELS.style.list, z.undefined(), () => promptRepo.listStyles())
  handle(IPC_CHANNELS.style.save, saveStylePresetSchema, (input) => {
    const style = promptRepo.saveStyle(input)
    broadcast(IPC_EVENTS.styleChanged)
    return style
  })
  handle(IPC_CHANNELS.style.remove, stylePresetIdSchema, (id) => {
    promptRepo.deleteStyle(id)
    broadcast(IPC_EVENTS.styleChanged)
  })

  handle(IPC_CHANNELS.skill.list, z.undefined(), () => promptRepo.listSkills())
  handle(IPC_CHANNELS.skill.save, saveSkillSchema, (input) => {
    const skill = promptRepo.saveSkill(input)
    broadcast(IPC_EVENTS.skillChanged)
    return skill
  })
  handle(IPC_CHANNELS.skill.remove, skillIdSchema, (id) => {
    promptRepo.deleteSkill(id)
    broadcast(IPC_EVENTS.skillChanged)
  })

  // ---------- 上下文预览 ----------
  handle(IPC_CHANNELS.context.preview, contextPreviewSchema, ({ projectId, chapterId }) =>
    getContextPreview(projectId, chapterId)
  )

  // ---------- 导出 / 导入 ----------
  handle(IPC_CHANNELS.export.book, exportBookSchema, ({ projectId, format }) =>
    exportBook(projectId, format)
  )
  handle(IPC_CHANNELS.export.chapter, exportChapterSchema, ({ chapterId, format }) =>
    exportChapter(chapterId, format)
  )
  handle(IPC_CHANNELS.import.chapters, importChaptersSchema, async ({ projectId }) => {
    const created = await importChapters(projectId)
    if (created && created.length > 0) broadcast(IPC_EVENTS.chapterChanged, {})
    return created
  })

  // ---------- 一键托管流水线 ----------
  handle(IPC_CHANNELS.pipeline.run, pipelineRunSchema, ({ projectId, idea }) => {
    void runPipeline(projectId, idea).catch(() => {})
  })
  handle(IPC_CHANNELS.pipeline.stop, projectIdSchema, (projectId) => stopPipeline(projectId))

  // ---------- Agent（阶段 3） ----------
  // 后台流式执行：立即返回，进度经 agent:delta / agent:step / agent:task 事件推送
  handle(IPC_CHANNELS.agent.send, agentSendSchema, ({ projectId, goal }) => {
    void runAgentTask(projectId, goal).catch(() => {})
  })
  handle(IPC_CHANNELS.agent.stop, agentStopSchema, ({ taskId }) => stopAgentTask(taskId))
  // 确认决策：唤醒运行时里挂起等待确认的写步骤
  handle(IPC_CHANNELS.agent.confirm, agentConfirmSchema, ({ stepId, decision }) =>
    confirmAgentStep(stepId, decision)
  )
  // 会话与消息持久化在迭代 3 接入，当前返回空集
  handle(IPC_CHANNELS.agent.conversations, agentConversationsSchema, () => [])
  handle(IPC_CHANNELS.agent.messages, agentMessagesSchema, () => [])
  handle(IPC_CHANNELS.agent.task, agentTaskSchema, ({ taskId }) => ({
    task: agentRepo.getTask(taskId),
    steps: agentRepo.listSteps(taskId)
  }))

  // ---------- 窗口 ----------
  // 单窗口应用：取焦点窗口，无焦点（最小化等）时退化为首个窗口
  const currentWindow = (): BrowserWindow | undefined =>
    BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  handle(IPC_CHANNELS.window.menuPopup, menuPopupSchema, ({ x, y, type }, event) => {
    const win = currentWindow()
    if (win) {
      event?.sender.send(IPC_EVENTS.menuPopupChanged, true)
      popupAppMenu(win, { x, y, type, callback: () => {
        event?.sender.send(IPC_EVENTS.menuPopupChanged, false)
      }})
    }
  })
  handle(IPC_CHANNELS.window.setTheme, titleBarThemeSchema, ({ mode }) => {
    const win = currentWindow()
    if (win) applyTitleBarTheme(win, mode)
  })
}
