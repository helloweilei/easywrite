import MDEditor from '@uiw/react-md-editor'
import { useThemeStore } from '@renderer/store/theme'

/**
 * 只读 Markdown 渲染（GFM 表格、代码块、任务列表），配色跟随应用主题。
 * Agent 消息、大纲节点正文等「用户/AI 写的富文本」统一走这里，
 * 紧凑排版由 styles/index.css 的 .markdown-compact 提供。
 */
export function MarkdownContent({ content }: { content: string }) {
  const theme = useThemeStore((state) => state.theme)
  return (
    <div data-color-mode={theme} className="min-w-0">
      <MDEditor.Markdown source={content} className="markdown-compact !bg-transparent" />
    </div>
  )
}
