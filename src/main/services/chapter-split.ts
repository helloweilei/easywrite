/**
 * 将导入的文稿文本拆分为章节（纯函数，与 electron / IPC 解耦以便单测）。
 * 识别三类章节标题行：
 * 1. Markdown 标题：`# 标题`（1-3 级）
 * 2. 中文章节：`第 3 章 xxx` / `第十二回 xxx`（数字支持汉字与阿拉伯）
 * 3. 英文章节：`Chapter 3 xxx`
 * 没有任何标题时返回单章（标题由调用方用文件名补充）。
 */
export function splitImportedChapters(raw: string): { title: string; content: string }[] {
  const headingPattern =
    /^\s*(?:#{1,3}\s+\S.*|第\s*[0-9零一二三四五六七八九十百千万]+\s*[章节卷回部集][^\n]*|Chapter\s+\d+.*)$/

  const lines = raw.split(/\r?\n/)
  const sections: { title: string; content: string }[] = []
  let current: { title: string; content: string } | null = null

  for (const line of lines) {
    if (headingPattern.test(line)) {
      if (current) sections.push(current)
      const title = line.trim().replace(/^#{1,3}\s+/, '')
      current = { title, content: '' }
    } else if (current) {
      current.content += (current.content ? '\n' : '') + line
    } else {
      // 首个标题之前的正文（如卷首语）：并入一个「前言」章节
      current = { title: '前言', content: line }
    }
  }
  if (current) sections.push(current)

  // 丢弃空章节（连续标题间无正文）与纯空白内容
  const meaningful = sections.filter(
    (s) => s.content.trim().length > 0 || sections.length === 1
  )
  return meaningful.length > 0 ? meaningful : [{ title: '未命名章节', content: raw }]
}
