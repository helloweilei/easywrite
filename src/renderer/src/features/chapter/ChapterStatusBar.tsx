import type { StreamMode } from './chapter-types'

interface ChapterStatusBarProps {
  error: string | null
  streaming: boolean
  mode: StreamMode
  partialRewrite: boolean
}

/** 进行中的 AI 操作文案：局部改写会明确提示「完成后替换」，避免误解为增量追加 */
function describeRunningMode(mode: StreamMode, partialRewrite: boolean): string {
  if (mode === 'continue') return '续写'
  if (mode === 'rewrite') return partialRewrite ? '改写选中段落（完成后替换）' : '改写'
  return '生成'
}

/** 章节状态行：错误信息与流式生成进度提示，二者互不影响、可同时出现 */
export function ChapterStatusBar({ error, streaming, mode, partialRewrite }: ChapterStatusBarProps) {
  return (
    <>
      {error && <p className="px-4 py-2 text-sm text-destructive">{error}</p>}
      {streaming && (
        <p className="px-4 py-1 text-xs text-muted-foreground">
          AI 正在{describeRunningMode(mode, partialRewrite)}…
        </p>
      )}
    </>
  )
}
