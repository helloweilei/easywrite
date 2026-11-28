/** 统计字数：中文网文习惯按字符计，忽略空白字符 */
export function countWords(text: string): number {
  return text.replace(/\s/g, '').length
}
