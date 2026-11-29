import { describe, expect, it } from 'vitest'
import { buildTree } from '../src/shared/outline-tree'
import type { OutlineNode } from '../src/shared/types'

function node(id: string, parentId: string | null, order: number, title = id): OutlineNode {
  return {
    id,
    projectId: 'p1',
    parentId,
    type: parentId ? 'chapter' : 'volume',
    title,
    content: '',
    order,
    chapterId: null
  }
}

describe('buildTree', () => {
  it('按 parentId 组装层级，并按 order 排序每层', () => {
    const nodes = [
      node('v2', null, 1, '第二卷'),
      node('v1', null, 0, '第一卷'),
      node('c2', 'v1', 1, '第二章'),
      node('c1', 'v1', 0, '第一章'),
      node('b1', 'c1', 0, '细纲一')
    ]
    const tree = buildTree(nodes)
    expect(tree.map((n) => n.node.title)).toEqual(['第一卷', '第二卷'])
    expect(tree[0].children.map((n) => n.node.title)).toEqual(['第一章', '第二章'])
    expect(tree[0].children[0].children.map((n) => n.node.title)).toEqual(['细纲一'])
  })

  it('孤儿节点（父被删）归入顶层而不是丢失', () => {
    const nodes = [node('v1', null, 0), node('c1', 'ghost', 0)]
    const tree = buildTree(nodes)
    const ids = tree.map((t) => t.node.id)
    expect(ids).toContain('c1')
    expect(ids).toContain('v1')
  })

  it('空列表返回空树', () => {
    expect(buildTree([])).toEqual([])
  })

  it('扁平列表（阶段 1 旧数据）退化为单层树', () => {
    const nodes = [node('c1', null, 0), node('c2', null, 1)]
    const tree = buildTree(nodes)
    expect(tree).toHaveLength(2)
    expect(tree.every((t) => t.children.length === 0)).toBe(true)
  })
})
