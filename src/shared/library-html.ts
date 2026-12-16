import { getLibraryNoteTitle } from './library'

// 资料库 HTML 导出：把 Markdown 转成独立可打开的网页。
// 所有用户文本先做 HTML 转义，再还原有限的 Markdown 语法，原始 HTML 标签只会按文本展示，
// 链接与图片仅放行 http(s) 等安全协议，避免导出的网页带入脚本。

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 仅放行常见安全协议与资料库本地素材协议 */
function isSafeUrl(url: string): boolean {
  const trimmed = url.trim()
  if (/^(https?:|mailto:|easywrite-asset:)/i.test(trimmed)) return true
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)
}

function renderInline(raw: string): string {
  let text = escapeHtml(raw)
  const codeSpans: string[] = []
  text = text.replace(/`([^`]+)`/g, (_, code: string) => {
    codeSpans.push(`<code>${code}</code>`)
    return `\u0000${codeSpans.length - 1}\u0000`
  })
  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, alt: string, url: string) => {
    return isSafeUrl(url) ? `<img alt="${alt}" src="${url}" />` : alt
  })
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, label: string, url: string) => {
    return isSafeUrl(url)
      ? `<a href="${url}" rel="noreferrer noopener">${label}</a>`
      : label
  })
  text = text
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_]+)_/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
  return text.replace(/\u0000(\d+)\u0000/g, (_, index: string) => codeSpans[Number(index)] ?? '')
}

function renderBlocks(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const blocks: string[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim()) {
      index += 1
      continue
    }

    const fence = /^\s*```/.exec(line)
    if (fence) {
      const codeLines: string[] = []
      index += 1
      while (index < lines.length && !/^\s*```/.test(lines[index])) {
        codeLines.push(lines[index])
        index += 1
      }
      index += 1
      blocks.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`)
      continue
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      const level = heading[1].length
      blocks.push(`<h${level}>${renderInline(heading[2].replace(/\s+#+\s*$/, ''))}</h${level}>`)
      index += 1
      continue
    }

    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push('<hr />')
      index += 1
      continue
    }

    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = []
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^\s*>\s?/, ''))
        index += 1
      }
      blocks.push(`<blockquote><p>${quoteLines.map(renderInline).join('<br />')}</p></blockquote>`)
      continue
    }

    const unordered = /^\s*[-*+]\s+/
    const ordered = /^\s*\d+\.\s+/
    if (unordered.test(line) || ordered.test(line)) {
      const pattern = unordered.test(line) ? unordered : ordered
      const tag = pattern === unordered ? 'ul' : 'ol'
      const items: string[] = []
      while (index < lines.length && pattern.test(lines[index])) {
        items.push(`<li>${renderInline(lines[index].replace(pattern, ''))}</li>`)
        index += 1
      }
      blocks.push(`<${tag}>${items.join('')}</${tag}>`)
      continue
    }

    const paragraphLines: string[] = []
    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^\s*(```|#{1,6}\s|>\s?|[-*+]\s+|\d+\.\s+)/.test(lines[index]) &&
      !/^\s*([-*_])(\s*\1){2,}\s*$/.test(lines[index])
    ) {
      paragraphLines.push(lines[index])
      index += 1
    }
    blocks.push(`<p>${paragraphLines.map(renderInline).join('<br />')}</p>`)
  }

  return blocks.join('\n')
}

/** 生成带样式的独立 HTML 文档，标题作为 h1 写在正文前 */
export function buildLibraryHtmlExport(title: string, content: string): string {
  const safeTitle = escapeHtml(getLibraryNoteTitle(title))
  const body = renderBlocks(content.trim())
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${safeTitle}</title>
<style>
  body { margin: 0; padding: 48px 24px; background: #ffffff; color: #1f2933; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; line-height: 1.75; }
  main { max-width: 760px; margin: 0 auto; }
  h1, h2, h3, h4, h5, h6 { line-height: 1.35; margin: 1.6em 0 0.6em; }
  h1 { margin-top: 0; font-size: 2rem; }
  p { margin: 0.8em 0; }
  a { color: #2563eb; }
  blockquote { margin: 1em 0; padding: 0.2em 1em; border-left: 3px solid #d0d7de; color: #57606a; }
  code { padding: 0.15em 0.35em; background: #f3f4f6; border-radius: 4px; font-family: "SFMono-Regular", Consolas, "Liberation Mono", monospace; font-size: 0.9em; }
  pre { padding: 16px; background: #f6f8fa; border-radius: 8px; overflow-x: auto; }
  pre code { padding: 0; background: transparent; }
  img { max-width: 100%; border-radius: 8px; }
  hr { border: none; border-top: 1px solid #d0d7de; margin: 2em 0; }
  ul, ol { padding-left: 1.6em; }
</style>
</head>
<body>
<main>
<h1>${safeTitle}</h1>
${body}
</main>
</body>
</html>
`
}
