import { z } from 'zod'
import { registerTool } from '../registry'
import { createFingerprint } from '../fingerprint'
import { getChapterNumber } from '../chapter-number'
import * as chapterRepo from '../../db/chapter.repo'
import * as outlineRepo from '../../db/outline.repo'
import * as contentRepo from '../../db/content.repo'
import * as projectRepo from '../../db/project.repo'

// 迭代 1 的 8 个只读工具：全部 risk=read，运行时直接执行、无需确认。
// 返回值统一为结构化对象，由 runtime 用 truncateToolResult 摘要后回喂模型。

/** 搜索上下文片段长度（关键词前后各 60 字） */
const SEARCH_CONTEXT = 60

export function registerReadTools(): void {
  registerTool({
    name: 'book.overview',
    description: '读取当前书籍的基本信息：书名、简介、题材标签与章节数量。开始任何任务前建议先调用，了解全书概况。',
    inputSchema: z.object({}),
    risk: 'read',
    category: 'read',
    run: async (_input, ctx) => {
      const project = projectRepo.getProject(ctx.projectId)
      const chapters = chapterRepo.listChapters(ctx.projectId)
      return {
        name: project.name,
        synopsis: project.synopsis,
        genre: project.genre,
        chapterCount: chapters.length
      }
    }
  })

  registerTool({
    name: 'chapter.list',
    description: '列出全书所有章节的标题、顺序、摘要与状态，用于定位要操作的章节 id。',
    inputSchema: z.object({}),
    risk: 'read',
    category: 'read',
    run: async (_input, ctx) => {
      const chapters = chapterRepo.listChapters(ctx.projectId)
      return {
        chapters: chapters.map((c, index) => ({
          id: c.id,
          title: c.title,
          // 对模型暴露的章节序号从 1 开始（与 UI、@ 引用一致）
          order: index + 1,
          // 列表场景下 80 字足以判断章节内容，避免多章摘要叠加撑爆上下文
          summary: c.summary.length > 80 ? `${c.summary.slice(0, 80)}…` : c.summary,
          status: c.status
        }))
      }
    }
  })

  registerTool({
    name: 'chapter.read',
    description: '读取指定章节的正文。可用 offset/limit 只读一段；返回的 fingerprint 是整章正文的指纹，后续对该章做任何写入（替换/追加/改写）时都要原样带回，以校验正文在期间未被改动。',
    inputSchema: z.object({
      chapterId: z.string().min(1),
      offset: z.number().int().min(0).optional(),
      limit: z.number().int().min(1).max(20000).optional()
    }),
    risk: 'read',
    category: 'read',
    run: async (input, ctx) => {
      const chapter = chapterRepo.getChapter(input.chapterId)
      if (chapter.projectId !== ctx.projectId) throw new Error('章节不属于当前项目')
      const offset = input.offset ?? 0
      const content = input.limit
        ? chapter.content.slice(offset, offset + input.limit)
        : chapter.content.slice(offset)
      return {
        chapterId: chapter.id,
        title: chapter.title,
        order: getChapterNumber(ctx.projectId, chapter.id),
        summary: chapter.summary,
        content,
        length: chapter.content.length,
        // 指纹始终按整章计算：写工具据此校验正文未被改动，与读取的切片无关
        fingerprint: createFingerprint(chapter.content)
      }
    }
  })

  registerTool({
    name: 'chapter.search',
    description: '按关键词在章节正文中搜索，返回匹配片段的章节、标题与上下文，用于定位某个情节或人物出现的章节。',
    inputSchema: z.object({
      query: z.string().min(1).max(100),
      chapterId: z.string().optional(),
      limit: z.number().int().min(1).max(20).optional()
    }),
    risk: 'read',
    category: 'read',
    run: async (input, ctx) => {
      const chapters = input.chapterId
        ? [chapterRepo.getChapter(input.chapterId)]
        : chapterRepo.listChapters(ctx.projectId).map((c) => chapterRepo.getChapter(c.id))

      const numbers = new Map(
        chapterRepo.listChapters(ctx.projectId).map((chapter, index) => [chapter.id, index + 1])
      )
      const limit = input.limit ?? 10
      const matches: { chapterId: string; title: string; order: number; snippet: string }[] = []
      for (const chapter of chapters) {
        const index = chapter.content.indexOf(input.query)
        if (index === -1) continue
        const start = Math.max(0, index - SEARCH_CONTEXT)
        const end = Math.min(chapter.content.length, index + input.query.length + SEARCH_CONTEXT)
        matches.push({
          chapterId: chapter.id,
          title: chapter.title,
          order: numbers.get(chapter.id) ?? 0,
          snippet: chapter.content.slice(start, end)
        })
        if (matches.length >= limit) break
      }
      return { query: input.query, matches }
    }
  })

  registerTool({
    name: 'outline.get',
    description: '读取全书大纲树（总纲/卷/章/细纲节点），了解整体结构规划。',
    inputSchema: z.object({}),
    risk: 'read',
    category: 'read',
    run: async (_input, ctx) => {
      const nodes = outlineRepo.getOutline(ctx.projectId)
      return {
        nodes: nodes.map((n) => ({
          id: n.id,
          parentId: n.parentId,
          type: n.type,
          title: n.title,
          content: n.content,
          order: n.order,
          chapterId: n.chapterId
        }))
      }
    }
  })

  registerTool({
    name: 'outline.read_node',
    description: '读取单个大纲节点的标题与细纲内容。',
    inputSchema: z.object({ nodeId: z.string().min(1) }),
    risk: 'read',
    category: 'read',
    run: async (input, ctx) => {
      const node = outlineRepo.getOutlineNode(input.nodeId)
      if (node.projectId !== ctx.projectId) throw new Error('大纲节点不属于当前项目')
      return {
        id: node.id,
        parentId: node.parentId,
        type: node.type,
        title: node.title,
        content: node.content,
        order: node.order,
        chapterId: node.chapterId
      }
    }
  })

  registerTool({
    name: 'world.list',
    description: '列出世界观设定分节；可用 keyword 按标题或内容过滤。',
    inputSchema: z.object({ keyword: z.string().max(100).optional() }),
    risk: 'read',
    category: 'read',
    run: async (input, ctx) => {
      const keyword = input.keyword?.trim().toLowerCase()
      const sections = contentRepo.getWorld(ctx.projectId)
      const filtered = keyword
        ? sections.filter(
            (s) =>
              s.title.toLowerCase().includes(keyword) || s.content.toLowerCase().includes(keyword)
          )
        : sections
      return {
        sections: filtered.map((s) => ({ id: s.id, title: s.title, content: s.content, order: s.order }))
      }
    }
  })

  registerTool({
    name: 'character.list',
    description: '列出角色及其人设；可用 keyword 按姓名或人设过滤。',
    inputSchema: z.object({ keyword: z.string().max(100).optional() }),
    risk: 'read',
    category: 'read',
    run: async (input, ctx) => {
      const keyword = input.keyword?.trim().toLowerCase()
      const characters = contentRepo.getCharacters(ctx.projectId)
      const filtered = keyword
        ? characters.filter(
            (c) =>
              c.name.toLowerCase().includes(keyword) || c.profile.toLowerCase().includes(keyword)
          )
        : characters
      return {
        characters: filtered.map((c) => ({ id: c.id, name: c.name, profile: c.profile, order: c.order }))
      }
    }
  })
}
