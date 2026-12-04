export const parseJSON = <T>(str: string): T | null => {
  try {
    return JSON.parse(str) as T
  } catch (err) {
    console.warn('parseJSON error:', err)
    return null
  }
}

export const stringifyJSON = (obj: unknown): string => {
  try {
    return JSON.stringify(obj)
  } catch (err) {
    console.warn('stringifyJSON error:', err)
    return ''
  }
}

/** 统计字数：中文网文习惯按非空白字符数计 */
export function countWords(text: string): number {
  return text.replace(/\s/g, '').length
}

/** 格式化字数展示：不足一万按千分位显示，满一万显示为「x.x 万字」 */
export function formatWordCount(count: number): string {
  const safe = Math.max(0, Math.floor(count))
  if (safe < 10000) return `${safe.toLocaleString('zh-CN')} 字`
  const wan = (safe / 10000).toFixed(1).replace(/\.0$/, '')
  return `${wan} 万字`
}
