import MDEditor from '@uiw/react-md-editor'
import { useThemeStore } from '@renderer/store/theme'

/**
 * Agent 助手回复的 Markdown 渲染。
 * 与章节正文预览共用 @uiw/react-markdown-preview（支持 GFM 表格、代码块、任务列表），
 * 配色跟随应用主题；块级间距在 styles/index.css 的 .agent-markdown 中压紧，贴合聊天气泡。
 */
export function MarkdownContent({ content }: { content: string }) {
  const theme = useThemeStore((state) => state.theme)
  return (
    <div data-color-mode={theme} className="min-w-0">
      <MDEditor.Markdown source={content} className="agent-markdown !bg-transparent" />
    </div>
  )
}
