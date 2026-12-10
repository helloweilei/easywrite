import { BrowserWindow, dialog } from 'electron'
import { randomUUID } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import * as contentRepo from '../db/content.repo'
import * as graphRepo from '../db/knowledge-graph.repo'
import * as projectRepo from '../db/project.repo'
import {
  kgFileSchema,
  type KgChangeSummary,
  type KgFileExportInput,
  type KgImportMode,
  type KnowledgeGraphFile
} from '@shared/knowledge-graph'
import {
  fileToGraphDraft,
  planGraphMerge,
  toKnowledgeGraphFile,
  type GraphDraft,
  type MergePlan
} from '@shared/knowledge-graph-ops'

// 知识图谱的编排层：同步作品、文件导入导出。合并规则在 shared 纯函数里，落库在 repo 里，
// 这里只负责把两者串起来并处理文件对话框等副作用。

/** 导入文件大小上限：图谱 JSON 正常不过几百 KB，5MB 足够并能拒绝误选的大文件 */
const MAX_IMPORT_BYTES = 5 * 1024 * 1024

const JSON_FILTERS: Electron.FileFilter[] = [{ name: '知识图谱 JSON', extensions: ['json'] }]

/** 对话框挂到发起请求的窗口上（知识图谱是独立窗口，不能用主窗口当父窗口） */
function ownerWindow(): BrowserWindow | undefined {
  return BrowserWindow.getFocusedWindow() ?? undefined
}

function summarize(plan: MergePlan): KgChangeSummary {
  return {
    addedNodeIds: plan.createNodes.map((node) => node.id),
    addedEdgeCount: plan.createEdges.length,
    updatedNodeCount: plan.updateNodes.length
  }
}

/** 把草稿合并进作品图谱并落库；replace 时以空图为基准规划，再整体替换 */
export function mergeDraftIntoGraph(
  projectId: string,
  draft: GraphDraft,
  replace = false
): KgChangeSummary {
  const base = replace ? { nodes: [], edges: [] } : graphRepo.getGraph(projectId)
  const plan = planGraphMerge(base, draft, randomUUID)
  graphRepo.applyMergePlan(projectId, plan, replace)
  return summarize(plan)
}

/** 从作品同步：角色 → 人物节点，世界观分节 → 设定节点；按来源 id 去重，可反复执行 */
export function syncFromProject(projectId: string): KgChangeSummary {
  const characters = contentRepo.getCharacters(projectId)
  const sections = contentRepo.getWorld(projectId)
  const draft: GraphDraft = {
    nodes: [
      ...characters.map((character) => ({
        key: character.id,
        sourceId: character.id,
        type: 'character' as const,
        name: character.name,
        description: character.profile
      })),
      ...sections.map((section) => ({
        key: section.id,
        sourceId: section.id,
        type: 'concept' as const,
        name: section.title,
        description: section.content
      }))
    ],
    edges: []
  }
  return mergeDraftIntoGraph(projectId, draft)
}

/** 导出为 JSON 文件：返回写入路径，用户取消返回 null */
export async function exportGraphFile(projectId: string): Promise<string | null> {
  const projectName = projectRepo.getProject(projectId).name
  const file = toKnowledgeGraphFile(graphRepo.getGraph(projectId), {
    projectName,
    exportedAt: new Date().toISOString()
  })
  const filePath = await askSavePath(`${sanitizeFileName(projectName)}-知识图谱.json`)
  if (!filePath) return null

  writeFileSync(filePath, JSON.stringify(file, null, 2), 'utf-8')
  return filePath
}

/** 通用图谱不入库：把渲染进程内存中的图谱直接写成 JSON 文件，返回路径，取消返回 null */
export async function saveGraphFile(input: KgFileExportInput): Promise<string | null> {
  const filePath = await askSavePath(sanitizeFileName(input.defaultName))
  if (!filePath) return null

  writeFileSync(filePath, JSON.stringify(input.file, null, 2), 'utf-8')
  return filePath
}

/** 弹出保存对话框，返回用户选择的路径；取消返回 null */
async function askSavePath(defaultPath: string): Promise<string | null> {
  const options = {
    title: '导出知识图谱',
    defaultPath,
    filters: JSON_FILTERS
  }
  const owner = ownerWindow()
  const result = owner
    ? await dialog.showSaveDialog(owner, options)
    : await dialog.showSaveDialog(options)
  return result.canceled || !result.filePath ? null : result.filePath
}

/** 选择并解析知识图谱文件：校验格式后返回内容与文件名，用户取消返回 null */
export async function pickGraphFile(): Promise<{
  file: KnowledgeGraphFile
  fileName: string
} | null> {
  const options = {
    title: '导入知识图谱',
    filters: JSON_FILTERS,
    properties: ['openFile' as const]
  }
  const owner = ownerWindow()
  const result = owner
    ? await dialog.showOpenDialog(owner, options)
    : await dialog.showOpenDialog(options)
  const filePath = result.filePaths[0]
  if (result.canceled || !filePath) return null

  if (statSync(filePath).size > MAX_IMPORT_BYTES) {
    throw new Error('文件过大（超过 5MB），请确认选择的是知识图谱文件')
  }

  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(filePath, 'utf-8'))
  } catch {
    throw new Error('文件不是合法的 JSON')
  }
  const parsed = kgFileSchema.safeParse(raw)
  if (!parsed.success) throw new Error('文件格式不正确：请选择由 EasyWrite 导出的知识图谱文件')
  return { file: parsed.data, fileName: basename(filePath) }
}

/** 从 JSON 文件导入作品图谱：按 mode 合并或替换；用户取消返回 null */
export async function importGraphFile(
  projectId: string,
  mode: KgImportMode
): Promise<KgChangeSummary | null> {
  const picked = await pickGraphFile()
  if (!picked) return null
  return mergeDraftIntoGraph(projectId, fileToGraphDraft(picked.file), mode === 'replace')
}

/** 去掉 Windows 文件名非法字符，避免保存对话框默认名报错 */
function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim() || '未命名作品'
}
