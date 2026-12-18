import { contextBridge, ipcRenderer } from 'electron'
import type {
  Chapter,
  ChapterVersion,
  ChapterWithContent,
  ChapterWithOutlineResult,
  Character,
  ContextPreview,
  ModelConfig,
  OutlineNode,
  Project,
  ProjectSummary,
  Skill,
  StylePreset,
  WorldSection,
  AgentStep,
  AgentTask,
  ArchivedConversation,
  Conversation,
  ConversationMessage,
  ConversationScope,
  IpcResult
} from '@shared/types'
import type {
  CreateChapterInput,
  CreateChapterWithOutlineInput,
  CreateCharacterInput,
  CreateOutlineNodeInput,
  CreateProjectInput,
  CreateWorldSectionInput,
  ExpandCharacterInput,
  ExpandWorldSectionInput,
  ExportBookInput,
  ExportChapterInput,
  ImportChaptersInput,
  MenuPopupInput,
  MoveOutlineInput,
  OutlineCreateChapterInput,
  PipelineRunInput,
  RestoreChapterVersionInput,
  ReorderOutlineInput,
  RewriteInput,
  SaveChapterInput,
  SaveChapterVersionInput,
  SaveCharacterInput,
  SaveModelInput,
  SaveOutlineNodeInput,
  SaveSkillInput,
  SaveStylePresetInput,
  SaveWorldSectionInput,
  TitleBarThemeInput,
  UpdateProjectInput,
  AgentChooseInput,
  AgentConfirmInput,
  AgentSendInput,
  AgentStopInput
} from '@shared/ipc-schema'
import type { UserChoiceAnswer } from '@shared/choice'
import type { GenerationOptions } from '@shared/types'
import type {
  KgAiBuildInput,
  KgAiExpandInput,
  KgChangeSummary,
  KgEdge,
  KgFileExportInput,
  KgImportInput,
  KgNode,
  KgStandaloneImportResult,
  KnowledgeGraph,
  SaveKgEdgeInput,
  SaveKgNodeInput
} from '@shared/knowledge-graph'
import type { ClueBoard } from '@shared/clues'
import type {
  CreateLibraryNoteInput,
  ExportLibraryNotesInput,
  ImportLibraryFilesInput,
  LibraryExportNotesResult,
  LibraryFolder,
  LibraryNote,
  LibraryNoteSummary,
  ListLibraryNotesInput,
  MoveLibraryNoteInput,
  SaveLibraryExportFileInput,
  SaveLibraryFolderInput,
  SaveLibraryImageInput,
  SaveLibraryNoteInput,
  SetLibraryNotePinnedInput
} from '@shared/library'
import {
  IPC_CHANNELS,
  IPC_EVENTS,
  type IpcChannel,
  type IpcEventChannel
} from '@shared/ipc-channels'

/** 渲染进程只通过这里的白名单 API 与主进程通信，绝不直接暴露 ipcRenderer */
function invoke<T>(channel: IpcChannel, payload?: unknown): Promise<IpcResult<T>> {
  return ipcRenderer.invoke(channel, payload)
}

/** 订阅指定广播事件，返回取消订阅函数（组件卸载时务必调用以避免泄漏） */
function subscribe(channel: IpcEventChannel, listener: (payload: unknown) => void): () => void {
  const subscription = (_event: unknown, payload: unknown) => listener(payload)
  ipcRenderer.on(channel, subscription)
  return () => ipcRenderer.removeListener(channel, subscription)
}

const api = {
  project: {
    list: () => invoke<ProjectSummary[]>(IPC_CHANNELS.project.list),
    get: (id: string) => invoke<Project>(IPC_CHANNELS.project.get, id),
    create: (input: CreateProjectInput) => invoke<Project>(IPC_CHANNELS.project.create, input),
    update: (input: UpdateProjectInput) => invoke<Project>(IPC_CHANNELS.project.update, input),
    pickCover: () => invoke<string | null>(IPC_CHANNELS.project.pickCover),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.project.delete, id)
  },
  model: {
    list: () => invoke<ModelConfig[]>(IPC_CHANNELS.model.list),
    save: (input: SaveModelInput) => invoke<ModelConfig>(IPC_CHANNELS.model.save, input),
    setDefault: (id: string) => invoke<ModelConfig>(IPC_CHANNELS.model.setDefault, id),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.model.remove, id),
    test: (id: string) => invoke<string>(IPC_CHANNELS.model.test, id)
  },
  chapter: {
    list: (projectId: string) => invoke<Chapter[]>(IPC_CHANNELS.chapter.list, projectId),
    get: (id: string) => invoke<ChapterWithContent>(IPC_CHANNELS.chapter.get, id),
    create: (input: CreateChapterInput) => invoke<Chapter>(IPC_CHANNELS.chapter.create, input),
    createWithOutline: (input: CreateChapterWithOutlineInput) =>
      invoke<ChapterWithOutlineResult>(IPC_CHANNELS.chapter.createWithOutline, input),
    save: (input: SaveChapterInput) => invoke<Chapter>(IPC_CHANNELS.chapter.save, input),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.chapter.remove, id),
    generate: (input: {
      projectId: string
      chapterId: string
      options?: GenerationOptions
    }) => invoke<void>(IPC_CHANNELS.chapter.generate, input),
    continue: (input: {
      projectId: string
      chapterId: string
      options?: GenerationOptions
    }) => invoke<void>(IPC_CHANNELS.chapter.continue, input),
    rewrite: (input: RewriteInput) => invoke<void>(IPC_CHANNELS.chapter.rewrite, input),
    stop: (chapterId: string) => invoke<void>(IPC_CHANNELS.chapter.stop, chapterId),
    versions: (chapterId: string) =>
      invoke<ChapterVersion[]>(IPC_CHANNELS.chapter.versions, chapterId),
    saveVersion: (input: SaveChapterVersionInput) =>
      invoke<ChapterVersion>(IPC_CHANNELS.chapter.saveVersion, input),
    restoreVersion: (input: RestoreChapterVersionInput) =>
      invoke<Chapter>(IPC_CHANNELS.chapter.restoreVersion, input)
  },
  outline: {
    get: (projectId: string) => invoke<OutlineNode[]>(IPC_CHANNELS.outline.get, projectId),
    generate: (projectId: string) => invoke<void>(IPC_CHANNELS.outline.generate, projectId),
    create: (input: CreateOutlineNodeInput) => invoke<OutlineNode>(IPC_CHANNELS.outline.create, input),
    save: (input: SaveOutlineNodeInput) => invoke<OutlineNode>(IPC_CHANNELS.outline.save, input),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.outline.remove, id),
    reorder: (input: ReorderOutlineInput) => invoke<void>(IPC_CHANNELS.outline.reorder, input),
    move: (input: MoveOutlineInput) => invoke<OutlineNode>(IPC_CHANNELS.outline.move, input),
    createChapter: (input: OutlineCreateChapterInput) =>
      invoke<string>(IPC_CHANNELS.outline.createChapter, input)
  },
  world: {
    get: (projectId: string) => invoke<WorldSection[]>(IPC_CHANNELS.world.get, projectId),
    create: (input: CreateWorldSectionInput) =>
      invoke<WorldSection>(IPC_CHANNELS.world.create, input),
    save: (input: SaveWorldSectionInput) => invoke<WorldSection>(IPC_CHANNELS.world.save, input),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.world.remove, id),
    expand: (input: ExpandWorldSectionInput) =>
      invoke<WorldSection>(IPC_CHANNELS.world.expand, input)
  },
  character: {
    list: (projectId: string) => invoke<Character[]>(IPC_CHANNELS.character.list, projectId),
    create: (input: CreateCharacterInput) => invoke<Character>(IPC_CHANNELS.character.create, input),
    save: (input: SaveCharacterInput) => invoke<Character>(IPC_CHANNELS.character.save, input),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.character.remove, id),
    expand: (input: ExpandCharacterInput) =>
      invoke<Character>(IPC_CHANNELS.character.expand, input)
  },
  style: {
    list: () => invoke<StylePreset[]>(IPC_CHANNELS.style.list),
    save: (input: SaveStylePresetInput) => invoke<StylePreset>(IPC_CHANNELS.style.save, input),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.style.remove, id)
  },
  skill: {
    list: () => invoke<Skill[]>(IPC_CHANNELS.skill.list),
    save: (input: SaveSkillInput) => invoke<Skill>(IPC_CHANNELS.skill.save, input),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.skill.remove, id)
  },
  context: {
    preview: (projectId: string, chapterId: string) =>
      invoke<ContextPreview>(IPC_CHANNELS.context.preview, { projectId, chapterId })
  },
  export: {
    book: (input: ExportBookInput) => invoke<string | null>(IPC_CHANNELS.export.book, input),
    chapter: (input: ExportChapterInput) =>
      invoke<string | null>(IPC_CHANNELS.export.chapter, input)
  },
  import: {
    chapters: (input: ImportChaptersInput) =>
      invoke<string[] | null>(IPC_CHANNELS.import.chapters, input)
  },
  pipeline: {
    run: (input: PipelineRunInput) => invoke<void>(IPC_CHANNELS.pipeline.run, input),
    stop: (projectId: string) => invoke<void>(IPC_CHANNELS.pipeline.stop, projectId)
  },
  agent: {
    send: (input: AgentSendInput) => invoke<void>(IPC_CHANNELS.agent.send, input),
    stop: (input: AgentStopInput) => invoke<void>(IPC_CHANNELS.agent.stop, input),
    confirm: (input: AgentConfirmInput) => invoke<void>(IPC_CHANNELS.agent.confirm, input),
    /** 提交选项卡选择：返回用户最终选择（自由输入项带 text） */
    choose: (input: AgentChooseInput) =>
      invoke<UserChoiceAnswer>(IPC_CHANNELS.agent.choose, input),
    /** 按域读取会话列表：项目域需带 projectId，全局域不带 */
    conversations: (input: { scope: ConversationScope; projectId?: string }) =>
      invoke<Conversation[]>(IPC_CHANNELS.agent.conversations, input),
    messages: (conversationId: string) =>
      invoke<ConversationMessage[]>(IPC_CHANNELS.agent.messages, { conversationId }),
    task: (taskId: string) =>
      invoke<{ task: AgentTask; steps: AgentStep[] }>(IPC_CHANNELS.agent.task, { taskId }),
    /** 重命名会话：返回更新后的会话，渲染进程据此同步 tab 标题 */
    renameConversation: (input: { conversationId: string; title: string }) =>
      invoke<Conversation>(IPC_CHANNELS.agent.renameConversation, input),
    /** 归档会话：归档后从历史列表隐藏且不可继续查看 */
    archiveConversation: (conversationId: string) =>
      invoke<void>(IPC_CHANNELS.agent.archiveConversation, { conversationId }),
    /** 所有项目的已归档会话（设置页存储管理） */
    archivedConversations: () =>
      invoke<ArchivedConversation[]>(IPC_CHANNELS.agent.archivedConversations, {}),
    /** 彻底删除单个会话及其消息/任务记录 */
    removeConversation: (conversationId: string) =>
      invoke<void>(IPC_CHANNELS.agent.removeConversation, { conversationId }),
    /** 一键删除所有已归档会话 */
    clearArchivedConversations: () =>
      invoke<number>(IPC_CHANNELS.agent.clearArchivedConversations, {})
  },
  knowledgeGraph: {
    get: (projectId: string) =>
      invoke<KnowledgeGraph>(IPC_CHANNELS.knowledgeGraph.get, { projectId }),
    /** 带 id 为更新，否则新建 */
    saveNode: (input: SaveKgNodeInput) => invoke<KgNode>(IPC_CHANNELS.knowledgeGraph.saveNode, input),
    /** 删除节点会级联删除与之相连的关系 */
    removeNode: (nodeId: string) => invoke<void>(IPC_CHANNELS.knowledgeGraph.removeNode, nodeId),
    saveEdge: (input: SaveKgEdgeInput) => invoke<KgEdge>(IPC_CHANNELS.knowledgeGraph.saveEdge, input),
    removeEdge: (edgeId: string) => invoke<void>(IPC_CHANNELS.knowledgeGraph.removeEdge, edgeId),
    syncFromProject: (projectId: string) =>
      invoke<KgChangeSummary>(IPC_CHANNELS.knowledgeGraph.syncFromProject, { projectId }),
    /** 用户取消选择文件时返回 null */
    importFile: (input: KgImportInput) =>
      invoke<KgChangeSummary | null>(IPC_CHANNELS.knowledgeGraph.importFile, input),
    /** 返回写入路径，用户取消返回 null */
    exportFile: (projectId: string) =>
      invoke<string | null>(IPC_CHANNELS.knowledgeGraph.exportFile, { projectId }),
    /** 独立图谱：选择并校验 JSON 文件，返回内容与文件名 */
    importStandaloneFile: () =>
      invoke<KgStandaloneImportResult | null>(
        IPC_CHANNELS.knowledgeGraph.importStandaloneFile,
        {}
      ),
    /** 通用图谱：把内存图谱写成 JSON 文件，返回路径，用户取消返回 null */
    exportStandaloneFile: (input: KgFileExportInput) =>
      invoke<string | null>(IPC_CHANNELS.knowledgeGraph.exportStandaloneFile, input),
    aiBuild: (input: KgAiBuildInput) =>
      invoke<KgChangeSummary>(IPC_CHANNELS.knowledgeGraph.aiBuild, input),
    aiExpand: (input: KgAiExpandInput) =>
      invoke<KgChangeSummary>(IPC_CHANNELS.knowledgeGraph.aiExpand, input)
  },
  window: {
    /** 顶栏「编辑」按钮弹出原生菜单（坐标为按钮位置，DIP） */
    menuPopup: (input: MenuPopupInput) => invoke<void>(IPC_CHANNELS.window.menuPopup, input),
    /** 主题切换时同步 Windows 标题栏 overlay 配色 */
    setTheme: (input: TitleBarThemeInput) => invoke<void>(IPC_CHANNELS.window.setTheme, input),
    openGraphWindow: (projectId: string) =>
      invoke<void>(IPC_CHANNELS.window.openGraphWindow, { projectId })
  },
  clue: {
    get: (projectId: string) => invoke<ClueBoard>(IPC_CHANNELS.clue.get, { projectId }),
    save: (input: { projectId: string; board: ClueBoard }) =>
      invoke<ClueBoard>(IPC_CHANNELS.clue.save, input)
  },
  library: {
    listFolders: () => invoke<LibraryFolder[]>(IPC_CHANNELS.library.listFolders),
    saveFolder: (input: SaveLibraryFolderInput) =>
      invoke<LibraryFolder>(IPC_CHANNELS.library.saveFolder, input),
    deleteFolder: (id: string) => invoke<void>(IPC_CHANNELS.library.deleteFolder, id),
    listNotes: (input: ListLibraryNotesInput) =>
      invoke<LibraryNoteSummary[]>(IPC_CHANNELS.library.listNotes, input),
    getNote: (id: string) => invoke<LibraryNote>(IPC_CHANNELS.library.getNote, id),
    createNote: (input: CreateLibraryNoteInput) =>
      invoke<LibraryNote>(IPC_CHANNELS.library.createNote, input),
    saveNote: (input: SaveLibraryNoteInput) =>
      invoke<LibraryNote>(IPC_CHANNELS.library.saveNote, input),
    discardEmptyNote: (id: string) => invoke<void>(IPC_CHANNELS.library.discardEmptyNote, id),
    trashNote: (id: string) => invoke<void>(IPC_CHANNELS.library.trashNote, id),
    restoreNote: (id: string) => invoke<void>(IPC_CHANNELS.library.restoreNote, id),
    purgeNote: (id: string) => invoke<void>(IPC_CHANNELS.library.purgeNote, id),
    clearTrash: () => invoke<number>(IPC_CHANNELS.library.clearTrash),
    setNotePinned: (input: SetLibraryNotePinnedInput) =>
      invoke<LibraryNote>(IPC_CHANNELS.library.setNotePinned, input),
    moveNote: (input: MoveLibraryNoteInput) =>
      invoke<LibraryNote>(IPC_CHANNELS.library.moveNote, input),
    importFiles: (input: ImportLibraryFilesInput) =>
      invoke<number | null>(IPC_CHANNELS.library.importFiles, input),
    saveExportFile: (input: SaveLibraryExportFileInput) =>
      invoke<string | null>(IPC_CHANNELS.library.saveExportFile, input),
    exportNotes: (input: ExportLibraryNotesInput) =>
      invoke<LibraryExportNotesResult | null>(IPC_CHANNELS.library.exportNotes, input),
    saveImage: (input: SaveLibraryImageInput) =>
      invoke<string>(IPC_CHANNELS.library.saveImage, input)
  },
  events: {
    /** 订阅任意广播事件（通道受 IpcEventChannel 约束），回调收到事件 payload */
    on: subscribe,
    /** 项目数据变更（新建 / 删除 / 其它窗口或 Agent 的改动） */
    onProjectChanged: (listener: () => void) => subscribe(IPC_EVENTS.projectChanged, listener)
  }
}

export type Api = typeof api

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('api', api)
} else {
  // 非隔离环境的降级路径（正常不会进入），保证开发期可调试；用 globalThis 兼容无 DOM 的类型环境
  Object.assign(globalThis, { api })
}
