// 段落级纯文本 diff（行级 LCS）：写操作确认卡据此渲染「新增/删除/上下文」三色对比。

export interface DiffLine {
  type: 'added' | 'removed' | 'context'
  text: string
}

/**
 * 计算 before/after 的行级 diff（最长公共子序列）。
 * 用于确认卡展示写操作的前后对比；before/after 通常只覆盖被改写的区间，行数可控。
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split('\n')
  const b = after.split('\n')
  const n = a.length
  const m = b.length

  // dp[i][j] = a 前 i 行与 b 前 j 行的 LCS 长度
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      dp[i][j] =
        a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1])
    }
  }

  // 回溯拼出 diff 序列（反向收集再反转）
  const result: DiffLine[] = []
  let i = n
  let j = m
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      result.push({ type: 'context', text: a[i - 1] })
      i -= 1
      j -= 1
    } else if (dp[i - 1][j] > dp[i][j - 1]) {
      result.push({ type: 'removed', text: a[i - 1] })
      i -= 1
    } else {
      result.push({ type: 'added', text: b[j - 1] })
      j -= 1
    }
  }
  while (i > 0) {
    result.push({ type: 'removed', text: a[i - 1] })
    i -= 1
  }
  while (j > 0) {
    result.push({ type: 'added', text: b[j - 1] })
    j -= 1
  }
  return result.reverse()
}
