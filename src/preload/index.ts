import { contextBridge, ipcRenderer } from 'electron'
import type {
  Chapter,
  ChapterWithContent,
  Character,
  ModelConfig,
  OutlineNode,
  Project,
  ProjectSummary,
  WorldSection,
  IpcResult
} from '@shared/types'
import type {
  CreateChapterInput,
  CreateCharacterInput,
  CreateOutlineNodeInput,
  CreateProjectInput,
  CreateWorldSectionInput,
  OutlineCreateChapterInput,
  PipelineRunInput,
  ReorderOutlineInput,
  RewriteInput,
  SaveChapterInput,
  SaveCharacterInput,
  SaveModelInput,
  SaveOutlineNodeInput,
  SaveWorldSectionInput
} from '@shared/ipc-schema'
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
    list: () => invoke<ProjectSummary[]>('project:list'),
    get: (id: string) => invoke<Project>(IPC_CHANNELS.project.get, id),
    create: (input: CreateProjectInput) => invoke<Project>(IPC_CHANNELS.project.create, input),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.project.delete, id)
  },
  model: {
    list: () => invoke<ModelConfig[]>(IPC_CHANNELS.model.list),
    save: (input: SaveModelInput) => invoke<ModelConfig>(IPC_CHANNELS.model.save, input),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.model.remove, id),
    test: (id: string) => invoke<string>(IPC_CHANNELS.model.test, id)
  },
  chapter: {
    list: (projectId: string) => invoke<Chapter[]>(IPC_CHANNELS.chapter.list, projectId),
    get: (id: string) => invoke<ChapterWithContent>(IPC_CHANNELS.chapter.get, id),
    create: (input: CreateChapterInput) => invoke<Chapter>(IPC_CHANNELS.chapter.create, input),
    save: (input: SaveChapterInput) => invoke<Chapter>(IPC_CHANNELS.chapter.save, input),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.chapter.remove, id),
    generate: (input: { projectId: string; chapterId: string }) =>
      invoke<void>(IPC_CHANNELS.chapter.generate, input),
    continue: (input: { projectId: string; chapterId: string }) =>
      invoke<void>(IPC_CHANNELS.chapter.continue, input),
    rewrite: (input: RewriteInput) => invoke<void>(IPC_CHANNELS.chapter.rewrite, input),
    stop: (chapterId: string) => invoke<void>(IPC_CHANNELS.chapter.stop, chapterId)
  },
  outline: {
    get: (projectId: string) => invoke<OutlineNode[]>(IPC_CHANNELS.outline.get, projectId),
    generate: (projectId: string) => invoke<void>(IPC_CHANNELS.outline.generate, projectId),
    create: (input: CreateOutlineNodeInput) => invoke<OutlineNode>(IPC_CHANNELS.outline.create, input),
    save: (input: SaveOutlineNodeInput) => invoke<OutlineNode>(IPC_CHANNELS.outline.save, input),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.outline.remove, id),
    reorder: (input: ReorderOutlineInput) => invoke<void>(IPC_CHANNELS.outline.reorder, input),
    createChapter: (input: OutlineCreateChapterInput) =>
      invoke<string>(IPC_CHANNELS.outline.createChapter, input)
  },
  world: {
    get: (projectId: string) => invoke<WorldSection[]>(IPC_CHANNELS.world.get, projectId),
    create: (input: CreateWorldSectionInput) =>
      invoke<WorldSection>(IPC_CHANNELS.world.create, input),
    save: (input: SaveWorldSectionInput) => invoke<WorldSection>(IPC_CHANNELS.world.save, input),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.world.remove, id)
  },
  character: {
    list: (projectId: string) => invoke<Character[]>(IPC_CHANNELS.character.list, projectId),
    create: (input: CreateCharacterInput) => invoke<Character>(IPC_CHANNELS.character.create, input),
    save: (input: SaveCharacterInput) => invoke<Character>(IPC_CHANNELS.character.save, input),
    remove: (id: string) => invoke<void>(IPC_CHANNELS.character.remove, id)
  },
  pipeline: {
    run: (input: PipelineRunInput) => invoke<void>(IPC_CHANNELS.pipeline.run, input),
    stop: (projectId: string) => invoke<void>(IPC_CHANNELS.pipeline.stop, projectId)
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
