import { describe, expect, it } from 'vitest'
import { diffLines } from '../src/main/agent/diff'
import { acquireChapterWriteLock } from '../src/main/agent/write-lock'

describe('diffLines', () => {
  it('相同文本全部为 context', () => {
    const diff = diffLines('第一段\n第二段', '第一段\n第二段')
    expect(diff).toEqual([
      { type: 'context', text: '第一段' },
      { type: 'context', text: '第二段' }
    ])
  })

  it('单行替换输出 removed + added', () => {
    const diff = diffLines('旧内容', '新内容')
    expect(diff).toEqual([
      { type: 'removed', text: '旧内容' },
      { type: 'added', text: '新内容' }
    ])
  })

  it('多行混合：公共行保留为 context，差异行标记增删', () => {
    const diff = diffLines('a\nb\nc', 'a\nc\nd')
    expect(diff).toEqual([
      { type: 'context', text: 'a' },
      { type: 'removed', text: 'b' },
      { type: 'context', text: 'c' },
      { type: 'added', text: 'd' }
    ])
  })
})

describe('acquireChapterWriteLock', () => {
  it('同一章节的写入串行化，前一个 release 后下一个才获得', async () => {
    const order: string[] = []
    const releaseFirst = await acquireChapterWriteLock('chapter-1')
    const second = acquireChapterWriteLock('chapter-1').then(() => {
      order.push('second')
    })

    // 第一个锁尚未释放，第二个等待者不应获得
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(order).toEqual([])

    releaseFirst()
    await second
    expect(order).toEqual(['second'])
  })

  it('不同章节互不影响', async () => {
    const releaseA = await acquireChapterWriteLock('chapter-a')
    let bAcquired = false
    void acquireChapterWriteLock('chapter-b').then((releaseB) => {
      bAcquired = true
      releaseB()
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(bAcquired).toBe(true)
    releaseA()
  })
})
