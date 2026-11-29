/** 流式 AI 操作类型；null 表示当前没有进行中的生成 */
export type StreamMode = 'generate' | 'continue' | 'rewrite' | null

/** 正文选区：编辑器内的字符偏移，右开区间 [start, end) */
export interface TextSelection {
  start: number
  end: number
}

/** 导出格式：Markdown 或纯文本 */
export type ExportFormat = 'md' | 'txt'
