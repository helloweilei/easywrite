// 章节写入锁：Agent 写工具与手动生成互斥，同一章节的写入串行化。
// 跨章节互不影响；同一章节的获取排队，避免 Agent 改写与手动生成同时写坏正文。

const tails = new Map<string, Promise<unknown>>()

/**
 * 获取某章的写入锁，返回 release 函数（务必在 finally 中调用）。
 * 同一章节的并发获取按顺序排队；前一个持有者 release 后，下一个才继续。
 */
export async function acquireChapterWriteLock(chapterId: string): Promise<() => void> {
  const previous = tails.get(chapterId) ?? Promise.resolve()
  let release: () => void = () => {}
  const current = new Promise<void>((resolve) => {
    release = resolve
  })
  // 下一个等待者接在当前锁之后
  tails.set(chapterId, previous.then(() => current))
  return previous.then(() => release)
}
