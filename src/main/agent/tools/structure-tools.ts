import { z } from 'zod'
import { registerTool } from '../registry'
import { diffLines } from '../diff'
import { getChapterNumber } from '../chapter-number'
import { broadcast } from '../../utils/events'
import { IPC_EVENTS } from '@shared/ipc-channels'
import * as chapterRepo from '../../db/chapter.repo'
import * as outlineRepo from '../../db/outline.repo'
import * as contentRepo from '../../db/content.repo'

// 迭代 3 的结构类写工具：建章 / 改章名 / 大纲节点增改与移动 / 世界观与角色设定。
// 共同约定：
// - 一律校验条目属于当前项目，避免跨项目越权写入；
// - preview 提供 before/after 文本供确认卡渲染 diff，run 内 ctx.recordChange 落快照；
// - 落库后广播对应领域事件，让编辑器 / 大纲页 / 设定页即时刷新。

/** 把标题与正文拼成 diff 用的文本（标题单独一行，避免与正文混淆） */
function composeText(title: string, content: string): string {
  return `${title}\n\n${content}`
}

const nodeTypeSchema = z.enum(['root', 'volume', 'chapter', 'beat'])

const chapterCreateSchema = z.object({
  title: z.string().trim().min(1).max(100)
})

const chapterRenameSchema = z.object({
  chapterId: z.string().min(1),
  title: z.string().trim().min(1).max(100)
})

const outlineUpsertSchema = z.object({
  /** 传入则修改该节点的标题/内容；缺省则新建 */
  nodeId: z.string().min(1).optional(),
  /** 新建时的父节点；null 或省略表示顶层 */
  parentId: z.string().nullable().optional(),
  type: nodeTypeSchema.optional(),
  title: z.string().trim().min(1).max(100),
  content: z.string().max(20000).optional()
})

const outlineMoveSchema = z.object({
  nodeId: z.string().min(1),
  /** 目标父节点；null 表示移到顶层 */
  parentId: z.string().nullable(),
  index: z.number().int().min(0)
})

const worldUpsertSchema = z.object({
  sectionId: z.string().min(1).optional(),
  title: z.string().trim().min(1).max(100),
  content: z.string().max(20000).optional()
})

const characterUpsertSchema = z.object({
  characterId: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(50),
  profile: z.string().max(20000).optional()
})

/** 读取章节并校验归属 */
function loadChapter(projectId: string, chapterId: string) {
  const chapter = chapterRepo.getChapter(chapterId)
  if (chapter.projectId !== projectId) throw new Error('章节不属于当前项目')
  return chapter
}

/** 读取大纲节点并校验归属 */
function loadNode(projectId: string, nodeId: string) {
  const node = outlineRepo.getOutlineNode(nodeId)
  if (node.projectId !== projectId) throw new Error('大纲节点不属于当前项目')
  return node
}

export function registerStructureTools(): void {
  registerTool({
    name: 'chapter.create',
    description: '新建一个章节（追加到全书末尾，标题必填）。适合用户要求「加一章」时使用；正文可随后用 chapter.append 写入。',
    inputSchema: chapterCreateSchema,
    risk: 'write',
    category: 'write',
    preview: async (input) => ({
      entity: 'chapter',
      // 章节尚未创建，确认卡只需要展示标题与内容预览
      entityId: '',
      label: `新建章节：${input.title}`,
      before: '',
      after: composeText(input.title, ''),
      diff: diffLines('', composeText(input.title, ''))
    }),
    run: async (input, ctx) => {
      const chapter = chapterRepo.createChapter({ projectId: ctx.projectId, title: input.title })
      ctx.recordChange({
        entity: 'chapter',
        entityId: chapter.id,
        before: '',
        after: composeText(chapter.title, '')
      })
      broadcast(IPC_EVENTS.chapterChanged, { chapterId: chapter.id })
      return {
        chapterId: chapter.id,
        title: chapter.title,
        // 展示序号从 1 开始
        order: getChapterNumber(ctx.projectId, chapter.id)
      }
    }
  })

  registerTool({
    name: 'chapter.rename',
    description: '修改章节标题（不改正文）。需要先 chapter.list 或 chapter.read 拿到 chapterId。',
    inputSchema: chapterRenameSchema,
    risk: 'write',
    category: 'write',
    preview: async (input, ctx) => {
      const chapter = loadChapter(ctx.projectId, input.chapterId)
      return {
        entity: 'chapter',
        entityId: chapter.id,
        label: `第${getChapterNumber(ctx.projectId, chapter.id)}章 · 修改标题`,
        before: chapter.title,
        after: input.title,
        diff: diffLines(chapter.title, input.title)
      }
    },
    run: async (input, ctx) => {
      const chapter = loadChapter(ctx.projectId, input.chapterId)
      ctx.recordChange({
        entity: 'chapter',
        entityId: chapter.id,
        before: chapter.title,
        after: input.title
      })
      const saved = chapterRepo.saveChapter({ id: chapter.id, title: input.title })
      broadcast(IPC_EVENTS.chapterChanged, { chapterId: chapter.id })
      return { chapterId: saved.id, title: saved.title, order: saved.order }
    }
  })

  registerTool({
    name: 'outline.upsert_node',
    description:
      '新建或修改大纲节点。传 nodeId 表示修改该节点标题/细纲；不传则按 parentId 与 type 新建（type 默认 chapter，可选 root/volume/chapter/beat）。已有节点不支持通过本工具换父级，换位置请用 outline.move_node。',
    inputSchema: outlineUpsertSchema,
    risk: 'write',
    category: 'write',
    preview: async (input, ctx) => {
      if (!input.nodeId) {
        return {
          entity: 'outline',
          entityId: '',
          label: `新建大纲节点：${input.title}`,
          before: '',
          after: composeText(input.title, input.content ?? ''),
          diff: diffLines('', composeText(input.title, input.content ?? ''))
        }
      }
      const node = loadNode(ctx.projectId, input.nodeId)
      const after = composeText(
        input.title,
        input.content === undefined ? node.content : input.content
      )
      return {
        entity: 'outline',
        entityId: node.id,
        label: `大纲节点 · ${node.title}`,
        before: composeText(node.title, node.content),
        after,
        diff: diffLines(composeText(node.title, node.content), after)
      }
    },
    run: async (input, ctx) => {
      if (input.nodeId) {
        const node = loadNode(ctx.projectId, input.nodeId)
        ctx.recordChange({
          entity: 'outline',
          entityId: node.id,
          before: composeText(node.title, node.content),
          after: composeText(input.title, input.content ?? node.content)
        })
        const saved = outlineRepo.saveOutlineNode({
          id: node.id,
          title: input.title,
          ...(input.content === undefined ? {} : { content: input.content })
        })
        broadcast(IPC_EVENTS.outlineChanged, { nodeId: saved.id })
        return { nodeId: saved.id, title: saved.title, type: saved.type }
      }

      const created = outlineRepo.createOutlineNode({
        projectId: ctx.projectId,
        parentId: input.parentId ?? null,
        type: input.type ?? 'chapter',
        title: input.title,
        ...(input.content === undefined ? {} : { content: input.content })
      })
      ctx.recordChange({
        entity: 'outline',
        entityId: created.id,
        before: '',
        after: composeText(created.title, created.content)
      })
      broadcast(IPC_EVENTS.outlineChanged, { nodeId: created.id })
      return { nodeId: created.id, title: created.title, type: created.type, parentId: created.parentId }
    }
  })

  registerTool({
    name: 'outline.move_node',
    description: '移动大纲节点到指定父节点下的第 index 位（从 0 开始）。parentId 传 null 表示移到顶层。',
    inputSchema: outlineMoveSchema,
    risk: 'write',
    category: 'write',
    preview: async (input, ctx) => {
      const node = loadNode(ctx.projectId, input.nodeId)
      const parent = input.parentId ? loadNode(ctx.projectId, input.parentId) : null
      const target = parent ? `《${parent.title}》下第 ${input.index + 1} 位` : `顶层第 ${input.index + 1} 位`
      const before = `${node.title}（${node.parentId ? '子节点' : '顶层'}）`
      const after = `${node.title} → ${target}`
      return {
        entity: 'outline',
        entityId: node.id,
        label: `移动大纲节点：${node.title}`,
        before,
        after,
        diff: diffLines(before, after)
      }
    },
    run: async (input, ctx) => {
      const node = loadNode(ctx.projectId, input.nodeId)
      ctx.recordChange({
        entity: 'outline',
        entityId: node.id,
        before: node.parentId ?? '',
        after: input.parentId ?? ''
      })
      const moved = outlineRepo.moveOutlineNode({
        nodeId: input.nodeId,
        parentId: input.parentId,
        index: input.index
      })
      broadcast(IPC_EVENTS.outlineChanged, { nodeId: moved.id })
      return { nodeId: moved.id, parentId: moved.parentId, order: moved.order }
    }
  })

  registerTool({
    name: 'world.upsert',
    description:
      '新建或修改世界观设定条目。传 sectionId 表示修改该条目；不传则新建。标题与内容均为纯文本/Markdown。',
    inputSchema: worldUpsertSchema,
    risk: 'write',
    category: 'write',
    preview: async (input, ctx) => {
      if (!input.sectionId) {
        return {
          entity: 'world',
          entityId: '',
          label: `新建世界观条目：${input.title}`,
          before: '',
          after: composeText(input.title, input.content ?? ''),
          diff: diffLines('', composeText(input.title, input.content ?? ''))
        }
      }
      const section = contentRepo.getWorldSection(input.sectionId)
      if (section.projectId !== ctx.projectId) throw new Error('世界观条目不属当前项目')
      const after = composeText(input.title, input.content ?? section.content)
      return {
        entity: 'world',
        entityId: section.id,
        label: `世界观 · ${section.title}`,
        before: composeText(section.title, section.content),
        after,
        diff: diffLines(composeText(section.title, section.content), after)
      }
    },
    run: async (input, ctx) => {
      if (input.sectionId) {
        const section = contentRepo.getWorldSection(input.sectionId)
        if (section.projectId !== ctx.projectId) throw new Error('世界观条目不属当前项目')
        ctx.recordChange({
          entity: 'world',
          entityId: section.id,
          before: composeText(section.title, section.content),
          after: composeText(input.title, input.content ?? section.content)
        })
        const saved = contentRepo.saveWorldSection({
          id: section.id,
          title: input.title,
          ...(input.content === undefined ? {} : { content: input.content })
        })
        broadcast(IPC_EVENTS.worldChanged, { sectionId: saved.id })
        return { sectionId: saved.id, title: saved.title }
      }

      const created = contentRepo.createWorldSection({
        projectId: ctx.projectId,
        title: input.title,
        ...(input.content === undefined ? {} : { content: input.content })
      })
      ctx.recordChange({
        entity: 'world',
        entityId: created.id,
        before: '',
        after: composeText(created.title, created.content)
      })
      broadcast(IPC_EVENTS.worldChanged, { sectionId: created.id })
      return { sectionId: created.id, title: created.title }
    }
  })

  registerTool({
    name: 'character.upsert',
    description:
      '新建或修改角色卡（姓名 + 人设）。传 characterId 表示修改该角色；不传则新建。人设支持多行 Markdown。',
    inputSchema: characterUpsertSchema,
    risk: 'write',
    category: 'write',
    preview: async (input, ctx) => {
      if (!input.characterId) {
        return {
          entity: 'character',
          entityId: '',
          label: `新建角色：${input.name}`,
          before: '',
          after: composeText(input.name, input.profile ?? ''),
          diff: diffLines('', composeText(input.name, input.profile ?? ''))
        }
      }
      const character = contentRepo.getCharacter(input.characterId)
      if (character.projectId !== ctx.projectId) throw new Error('角色不属当前项目')
      const after = composeText(input.name, input.profile ?? character.profile)
      return {
        entity: 'character',
        entityId: character.id,
        label: `角色卡 · ${character.name}`,
        before: composeText(character.name, character.profile),
        after,
        diff: diffLines(composeText(character.name, character.profile), after)
      }
    },
    run: async (input, ctx) => {
      if (input.characterId) {
        const character = contentRepo.getCharacter(input.characterId)
        if (character.projectId !== ctx.projectId) throw new Error('角色不属当前项目')
        ctx.recordChange({
          entity: 'character',
          entityId: character.id,
          before: composeText(character.name, character.profile),
          after: composeText(input.name, input.profile ?? character.profile)
        })
        const saved = contentRepo.saveCharacter({
          id: character.id,
          name: input.name,
          ...(input.profile === undefined ? {} : { profile: input.profile })
        })
        broadcast(IPC_EVENTS.charactersChanged, { characterId: saved.id })
        return { characterId: saved.id, name: saved.name }
      }

      const created = contentRepo.createCharacter({
        projectId: ctx.projectId,
        name: input.name,
        ...(input.profile === undefined ? {} : { profile: input.profile })
      })
      ctx.recordChange({
        entity: 'character',
        entityId: created.id,
        before: '',
        after: composeText(created.name, created.profile)
      })
      broadcast(IPC_EVENTS.charactersChanged, { characterId: created.id })
      return { characterId: created.id, name: created.name }
    }
  })
}
