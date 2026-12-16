import { describe, expect, it } from 'vitest'
import {
  LIBRARY_NOTE_TITLE_MAX,
  buildLibraryNoteExcerpt,
  buildMarkdownExport,
  buildPlainTextExport,
  deriveLibraryNoteTitleFromContent,
  escapeRawHtmlForPreview,
  formatLibraryTime,
  getLibraryNoteTitle,
  listLibraryNotesSchema,
  markdownToPlainText,
  sanitizeLibraryFileName,
  saveLibraryExportFileSchema,
  saveLibraryFolderSchema,
  saveLibraryImageSchema,
  saveLibraryNoteSchema,
  toLibraryLikePattern
} from '../src/shared/library'
import { buildLibraryHtmlExport } from '../src/shared/library-html'

const NOTE_ID = '11111111-1111-4111-8111-111111111111'
const FOLDER_ID = '22222222-2222-4222-8222-222222222222'

describe('资料库 schema 校验', () => {
  it('文件夹名称去除首尾空白并限制长度', () => {
    expect(saveLibraryFolderSchema.parse({ name: '  灵感  ' })).toEqual({ name: '灵感' })
    expect(saveLibraryFolderSchema.parse({ id: FOLDER_ID, name: '资料' })).toEqual({
      id: FOLDER_ID,
      name: '资料'
    })
    expect(saveLibraryFolderSchema.safeParse({ name: '   ' }).success).toBe(false)
    expect(saveLibraryFolderSchema.safeParse({ name: 'a'.repeat(61) }).success).toBe(false)
  })

  it('列表查询提供默认值并校验排序与关键词长度', () => {
    expect(listLibraryNotesSchema.parse({})).toEqual({
      trashed: false,
      pinnedOnly: false,
      keyword: '',
      sort: 'updated'
    })
    expect(listLibraryNotesSchema.parse({ folderId: null, sort: 'title' })).toMatchObject({
      folderId: null,
      sort: 'title'
    })
    expect(listLibraryNotesSchema.parse({ folderId: FOLDER_ID }).folderId).toBe(FOLDER_ID)
    expect(listLibraryNotesSchema.safeParse({ sort: 'unknown' }).success).toBe(false)
    expect(listLibraryNotesSchema.safeParse({ keyword: 'k'.repeat(101) }).success).toBe(false)
  })

  it('笔记保存与置顶参数校验', () => {
    expect(saveLibraryNoteSchema.parse({ id: NOTE_ID })).toEqual({
      id: NOTE_ID,
      title: '',
      content: ''
    })
    expect(
      saveLibraryNoteSchema.safeParse({ id: NOTE_ID, title: 'a'.repeat(LIBRARY_NOTE_TITLE_MAX + 1) })
        .success
    ).toBe(false)
    expect(saveLibraryNoteSchema.safeParse({ id: 'not-uuid' }).success).toBe(false)
  })

  it('导出文件名仅允许 md/txt/html 且不含非法字符', () => {
    expect(saveLibraryExportFileSchema.safeParse({ fileName: '灵感.md', content: 'x' }).success).toBe(
      true
    )
    expect(saveLibraryExportFileSchema.safeParse({ fileName: 'a.txt', content: '' }).success).toBe(
      true
    )
    expect(saveLibraryExportFileSchema.safeParse({ fileName: 'a.html', content: '' }).success).toBe(
      true
    )
    expect(saveLibraryExportFileSchema.safeParse({ fileName: 'a.pdf', content: '' }).success).toBe(
      false
    )
    expect(
      saveLibraryExportFileSchema.safeParse({ fileName: '../a.md', content: '' }).success
    ).toBe(false)
  })

  it('粘贴图片 data URL 仅接受常见位图', () => {
    expect(
      saveLibraryImageSchema.safeParse({ dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }).success
    ).toBe(true)
    expect(
      saveLibraryImageSchema.safeParse({ dataUrl: 'data:image/jpeg;base64,/9j/4AAQ' }).success
    ).toBe(true)
    expect(saveLibraryImageSchema.safeParse({ dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }).success).toBe(
      false
    )
    expect(saveLibraryImageSchema.safeParse({ dataUrl: 'https://example.com/a.png' }).success).toBe(
      false
    )
  })
})

describe('资料库纯函数', () => {
  it('空标题回退为未命名笔记', () => {
    expect(getLibraryNoteTitle('  ')).toBe('未命名笔记')
    expect(getLibraryNoteTitle(' 灵感 ')).toBe('灵感')
  })

  it('Markdown 转纯文本去掉常见标记', () => {
    const markdown = [
      '# 标题',
      '',
      '> 引用内容',
      '',
      '- **加粗** 与 `代码`',
      '1. [链接](https://example.com)',
      '',
      '```ts',
      'const a = 1',
      '```'
    ].join('\n')
    const plain = markdownToPlainText(markdown)
    expect(plain).toContain('标题')
    expect(plain).toContain('加粗')
    expect(plain).toContain('链接')
    expect(plain).not.toContain('**')
    expect(plain).not.toContain('https://example.com')
    expect(plain).not.toContain('```')
  })

  it('摘要短文本原样返回，长文本截断并保留省略号与关键词上下文', () => {
    expect(buildLibraryNoteExcerpt('简短内容')).toBe('简短内容')
    const longText = `${'开头'.repeat(100)}关键词${'结尾'.repeat(100)}`
    const excerpt = buildLibraryNoteExcerpt(longText, '关键词', 40)
    expect(excerpt).toContain('关键词')
    expect(excerpt.startsWith('…')).toBe(true)
    expect(excerpt.endsWith('…')).toBe(true)
    expect(buildLibraryNoteExcerpt(longText, '', 40).endsWith('…')).toBe(true)
  })

  it('LIKE 模式转义通配符', () => {
    expect(toLibraryLikePattern('100%_a\\b')).toBe('%100\\%\\_a\\\\b%')
  })

  it('导出内容包含标题并输出纯文本', () => {
    expect(buildMarkdownExport('', '# 正文')).toBe('# 未命名笔记\n\n# 正文\n')
    expect(buildPlainTextExport('灵感', '## 小标题\n**重点**')).toBe('灵感\n\n小标题\n重点\n')
  })

  it('文件名清理非法字符并限制长度', () => {
    expect(sanitizeLibraryFileName('  我的/笔记:草稿?  ')).toBe('我的 笔记 草稿')
    expect(sanitizeLibraryFileName('...')).toBe('未命名笔记')
    expect(sanitizeLibraryFileName('a'.repeat(120)).length).toBe(80)
  })

  it('时间格式化区分同年与跨年，非法时间返回空串', () => {
    const now = new Date(2026, 5, 1, 12, 0)
    expect(formatLibraryTime(new Date(2026, 2, 5, 8, 7).toISOString(), now)).toBe('03-05 08:07')
    expect(formatLibraryTime(new Date(2025, 2, 5, 8, 7).toISOString(), now)).toBe(
      '2025-03-05 08:07'
    )
    expect(formatLibraryTime('invalid', now)).toBe('')
  })

  it('从内容首行推导标题并去掉 Markdown 前缀', () => {
    expect(deriveLibraryNoteTitleFromContent('\n## 摘抄「边城」\n正文')).toBe('摘抄「边城」')
    expect(deriveLibraryNoteTitleFromContent('   ')).toBe('')
    expect(deriveLibraryNoteTitleFromContent('很长的第一行'.repeat(20)).length).toBe(40)
  })

  it('预览前转义原始 HTML 标签', () => {
    expect(escapeRawHtmlForPreview('<script>alert(1)</script>')).toBe(
      '&lt;script>alert(1)&lt;/script>'
    )
    expect(escapeRawHtmlForPreview('<img src=x onerror=alert(1)>')).toBe(
      '&lt;img src=x onerror=alert(1)>'
    )
    expect(escapeRawHtmlForPreview('1 < 2 且 **加粗**')).toBe('1 < 2 且 **加粗**')
  })
})

describe('资料库 HTML 导出', () => {
  it('渲染基础 Markdown 并转义危险 HTML 与脚本链接', () => {
    const html = buildLibraryHtmlExport(
      '<标题>',
      [
        '# 小节',
        '',
        '**重点** 与 [安全链接](https://example.com) 和 [危险链接](javascript:alert(1))',
        '',
        '<script>alert(1)</script>',
        '',
        '- 列表项',
        '',
        '> 引用',
        '',
        '```',
        'const a = 1 < 2',
        '```'
      ].join('\n')
    )
    expect(html).toContain('<h1>&lt;标题&gt;</h1>')
    expect(html).toContain('<h1>小节</h1>')
    expect(html).toContain('<strong>重点</strong>')
    expect(html).toContain('<a href="https://example.com" rel="noreferrer noopener">安全链接</a>')
    expect(html).not.toContain('href="javascript:')
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('<li>列表项</li>')
    expect(html).toContain('<blockquote><p>引用</p></blockquote>')
    expect(html).toContain('<pre><code>const a = 1 &lt; 2</code></pre>')
  })
})
