/**
 * IPC 通道名：主进程、preload、渲染进程共用，避免字符串硬编码导致拼写不一致。
 * - IPC_CHANNELS：请求/响应型（ipcRenderer.invoke <-> ipcMain.handle）
 * - IPC_EVENTS：主进程 -> 渲染进程的广播（webContents.send <-> ipcRenderer.on）
 */
export const IPC_CHANNELS = {
  project: {
    list: 'project:list',
    get: 'project:get',
    create: 'project:create',
    update: 'project:update',
    pickCover: 'project:pickCover',
    delete: 'project:delete'
  },
  model: {
    list: 'model:list',
    save: 'model:save',
    setDefault: 'model:setDefault',
    remove: 'model:delete',
    test: 'model:test'
  },
  chapter: {
    list: 'chapter:list',
    get: 'chapter:get',
    create: 'chapter:create',
    createWithOutline: 'chapter:createWithOutline',
    save: 'chapter:save',
    remove: 'chapter:delete',
    generate: 'chapter:generate',
    continue: 'chapter:continue',
    rewrite: 'chapter:rewrite',
    stop: 'chapter:stop',
    versions: 'chapter:versions',
    saveVersion: 'chapter:saveVersion',
    restoreVersion: 'chapter:restoreVersion'
  },
  outline: {
    get: 'outline:get',
    generate: 'outline:generate',
    create: 'outline:create',
    save: 'outline:save',
    remove: 'outline:remove',
    reorder: 'outline:reorder',
    createChapter: 'outline:createChapter',
    move: 'outline:move'
  },
  world: {
    get: 'world:get',
    create: 'world:create',
    save: 'world:save',
    remove: 'world:remove',
    expand: 'world:expand'
  },
  character: {
    list: 'character:list',
    create: 'character:create',
    save: 'character:save',
    remove: 'character:remove',
    expand: 'character:expand'
  },
  style: {
    list: 'style:list',
    save: 'style:save',
    remove: 'style:delete'
  },
  skill: {
    list: 'skill:list',
    save: 'skill:save',
    remove: 'skill:delete'
  },
  context: {
    preview: 'context:preview'
  },
  export: {
    book: 'export:book',
    chapter: 'export:chapter'
  },
  import: {
    chapters: 'import:chapters'
  },
  pipeline: {
    run: 'pipeline:run',
    stop: 'pipeline:stop'
  },
  agent: {
    send: 'agent:send',
    stop: 'agent:stop',
    confirm: 'agent:confirm',
    /** 提交 user.choice 选项卡片的选择结果 */
    choose: 'agent:choose',
    conversations: 'agent:conversations',
    messages: 'agent:messages',
    task: 'agent:task',
    /** 重命名会话：只改标题，不改动消息内容与排序 */
    renameConversation: 'agent:conversation:rename',
    /** 归档会话：归档后从历史列表隐藏、不可继续查看 */
    archiveConversation: 'agent:conversation:archive',
    /** 已归档会话（跨项目，供设置页存储管理） */
    archivedConversations: 'agent:conversations:archived',
    /** 彻底删除单个会话及其消息/任务记录 */
    removeConversation: 'agent:conversation:delete',
    /** 一键删除全部已归档会话 */
    clearArchivedConversations: 'agent:conversations:archived:clear'
  },
  knowledgeGraph: {
    get: 'knowledgeGraph:get',
    saveNode: 'knowledgeGraph:saveNode',
    removeNode: 'knowledgeGraph:removeNode',
    saveEdge: 'knowledgeGraph:saveEdge',
    removeEdge: 'knowledgeGraph:removeEdge',
    /** 从作品的角色 / 世界观同步节点（按来源 id 去重） */
    syncFromProject: 'knowledgeGraph:syncFromProject',
    importFile: 'knowledgeGraph:import',
    exportFile: 'knowledgeGraph:export',
    /** 通用图谱不入库：选择并校验 JSON 文件后把内容交给渲染进程 */
    importStandaloneFile: 'knowledgeGraph:importStandaloneFile',
    /** 通用图谱不入库：把渲染进程内存中的图谱写成 JSON 文件 */
    exportStandaloneFile: 'knowledgeGraph:exportStandaloneFile',
    aiBuild: 'knowledgeGraph:aiBuild',
    aiExpand: 'knowledgeGraph:aiExpand',
  },
  window: {
    menuPopup: 'window:menuPopup',
    setTheme: 'window:setTheme',
    openGraphWindow: 'knowledgeGraph:openGraphWindow',
  },
  clue: {
    get: 'clue:get',
    save: 'clue:save'
  },
  library: {
    listFolders: 'library:listFolders',
    saveFolder: 'library:saveFolder',
    deleteFolder: 'library:deleteFolder',
    listNotes: 'library:listNotes',
    getNote: 'library:getNote',
    createNote: 'library:createNote',
    saveNote: 'library:saveNote',
    discardEmptyNote: 'library:discardEmptyNote',
    trashNote: 'library:trashNote',
    restoreNote: 'library:restoreNote',
    purgeNote: 'library:purgeNote',
    clearTrash: 'library:clearTrash',
    setNotePinned: 'library:setNotePinned',
    moveNote: 'library:moveNote',
    importFiles: 'library:importFiles',
    saveExportFile: 'library:saveExportFile',
    exportNotes: 'library:exportNotes',
    saveImage: 'library:saveImage'
  }
} as const

export const IPC_EVENTS = {
  projectChanged: 'project:changed',
  /** 章节正文流式增量 / 完成 / 失败 */
  chapterDelta: 'chapter:delta',
  chapterDone: 'chapter:done',
  chapterError: 'chapter:error',
  chapterChanged: 'chapter:changed',
  outlineChanged: 'outline:changed',
  worldChanged: 'world:changed',
  charactersChanged: 'characters:changed',
  skillChanged: 'skill:changed',
  styleChanged: 'style:changed',
  /** 资料库笔记或文件夹变更（新建/保存/删除等），供 Agent 刷新 @ 引用候选 */
  libraryChanged: 'library:changed',
  pipelineProgress: 'pipeline:progress',
  pipelineDone: 'pipeline:done',
  pipelineError: 'pipeline:error',
  /** 草稿流式增量：扩写 / 大纲 / 章节规划等「整段生成」任务的实时文本（scope 区分来源） */
  draftDelta: 'draft:delta',
  agentDelta: 'agent:delta',
  agentStep: 'agent:step',
  agentTask: 'agent:task',
  agentConfirm: 'agent:confirm',
  /** 模型思考过程流式增量（reasoning_content），payload: { taskId, delta } */
  agentThinking: 'agent:thinking',
  /** 工具声明的专属流式输出，payload: { taskId, stepId, delta } */
  agentToolStream: 'agent:toolStream',
  menuPopupChanged: 'window:menuPopupChanged',
  /** 知识图谱数据变更，payload: { projectId } */
  knowledgeGraphChanged: 'knowledgeGraph:changed',
  /** 知识图谱窗口已打开时再次从菜单进入：切换到指定作品，payload: { projectId } */
  knowledgeGraphOpenProject: 'knowledgeGraph:openProject'
} as const

type ValuesOf<T> = T[keyof T]

// 先取每个分组的值联合，再跨分组合并（若直接对「组联合」取 keyof 会得到交集，导致 never）
type ChannelGroupValues = {
  [K in keyof typeof IPC_CHANNELS]: ValuesOf<(typeof IPC_CHANNELS)[K]>
}

/** 所有请求/响应型通道名的联合类型 */
export type IpcChannel = ValuesOf<ChannelGroupValues>

/** 所有广播事件通道名的联合类型 */
export type IpcEventChannel = (typeof IPC_EVENTS)[keyof typeof IPC_EVENTS]
