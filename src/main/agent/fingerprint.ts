import { createHash } from 'node:crypto'

/**
 * 内容指纹：去空白后取 sha1 前 8 位，附去空白后的长度，形如 `a1b2c3d4:128`。
 * 用于写工具写入前校验正文是否被用户改动（定位漂移），指纹不符即中止该步。
 */
export function createFingerprint(text: string): string {
  const normalized = text.replace(/\s+/g, '')
  const hash = createHash('sha1').update(normalized).digest('hex').slice(0, 8)
  return `${hash}:${normalized.length}`
}
