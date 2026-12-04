import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { countWords, formatWordCount } from '../src/shared/utils'
import {
  coverDataUrlSchema,
  createProjectSchema,
  projectStatusSchema,
  updateProjectSchema
} from '../src/shared/ipc-schema'

const tempUserData = mkdtempSync(join(tmpdir(), 'easywrite-test-'))

vi.mock('electron', () => ({
  app: {
    getPath: () => tempUserData
  }
}))

import {
  deleteProjectDir,
  readProjectCoverDataUrl,
  saveProjectCover
} from '../src/main/storage/covers'

afterAll(() => {
  rmSync(tempUserData, { recursive: true, force: true })
})

describe('字数统计与格式化', () => {
  it('countWords 忽略所有空白字符', () => {
    expect(countWords('')).toBe(0)
    expect(countWords('  \n\t ')).toBe(0)
    expect(countWords('第一章 春风\n  故事开始了。')).toBe(11)
  })

  it('formatWordCount 在一万以下按千分位显示，满一万按万字显示', () => {
    expect(formatWordCount(0)).toBe('0 字')
    expect(formatWordCount(-5)).toBe('0 字')
    expect(formatWordCount(3420)).toBe('3,420 字')
    expect(formatWordCount(10000)).toBe('1 万字')
    expect(formatWordCount(12540)).toBe('1.3 万字')
    expect(formatWordCount(120000)).toBe('12 万字')
  })
})

describe('作品表单与状态校验', () => {
  it('支持草稿 / 完结 / 废弃三种写作状态', () => {
    expect(projectStatusSchema.parse('draft')).toBe('draft')
    expect(projectStatusSchema.parse('completed')).toBe('completed')
    expect(projectStatusSchema.parse('abandoned')).toBe('abandoned')
    expect(() => projectStatusSchema.parse('serializing')).toThrow()
  })

  it('coverDataUrlSchema 接受空串和合法图片 data URL，拒绝外部 URL', () => {
    expect(coverDataUrlSchema.parse('')).toBe('')
    expect(coverDataUrlSchema.parse('data:image/png;base64,AAAA')).toBe(
      'data:image/png;base64,AAAA'
    )
    expect(coverDataUrlSchema.parse('data:image/jpeg;base64,AAAA')).toBe(
      'data:image/jpeg;base64,AAAA'
    )
    expect(() => coverDataUrlSchema.parse('https://example.com/a.png')).toThrow()
    expect(() => coverDataUrlSchema.parse('data:image/svg+xml;base64,AAAA')).toThrow()
  })

  it('createProjectSchema 与 updateProjectSchema 校验书名、类型与目标字数', () => {
    const created = createProjectSchema.parse({
      name: '  山海卷  ',
      genre: ['玄幻', '仙侠'],
      status: 'draft',
      targetWords: 500000
    })
    expect(created.name).toBe('山海卷')
    expect(created.genre).toEqual(['玄幻', '仙侠'])

    const updated = updateProjectSchema.parse({
      id: '00000000-0000-4000-8000-000000000001',
      status: 'completed',
      cover: ''
    })
    expect(updated.status).toBe('completed')
    expect(updated.cover).toBe('')

    expect(() =>
      updateProjectSchema.parse({
        id: 'not-a-uuid',
        name: '测试'
      })
    ).toThrow()

    expect(() =>
      updateProjectSchema.parse({
        id: '00000000-0000-4000-8000-000000000001',
        genre: Array.from({ length: 11 }, (_, idx) => `类型${idx}`)
      })
    ).toThrow()
  })
})

describe('作品封面文件存储', () => {
  const projectId = '00000000-0000-4000-8000-000000000099'
  const pngSample = 'data:image/png;base64,iVBORw0KGgo='
  const jpgSample = 'data:image/jpeg;base64,/9j/4AAQ'

  it('写入、读取、替换并清除封面文件', () => {
    const pngPath = saveProjectCover(projectId, pngSample)
    expect(pngPath).toBe('assets/cover.png')
    expect(readProjectCoverDataUrl(projectId, pngPath)).toBe(pngSample)

    // 更换格式后旧封面文件被清理，新路径正确读取
    const jpgPath = saveProjectCover(projectId, jpgSample)
    expect(jpgPath).toBe('assets/cover.jpg')
    expect(readProjectCoverDataUrl(projectId, pngPath)).toBe('')
    expect(readProjectCoverDataUrl(projectId, jpgPath)).toBe(jpgSample)

    // 清除封面
    expect(saveProjectCover(projectId, '')).toBe('')
    expect(readProjectCoverDataUrl(projectId, jpgPath)).toBe('')
  })

  it('拒绝路径穿越读取封面', () => {
    expect(readProjectCoverDataUrl(projectId, '../../secret.png')).toBe('')
  })

  it('删除作品目录会清理所有本地资源', () => {
    const path = saveProjectCover(projectId, pngSample)
    expect(readProjectCoverDataUrl(projectId, path)).toBe(pngSample)
    deleteProjectDir(projectId)
    expect(readProjectCoverDataUrl(projectId, path)).toBe('')
  })
})
