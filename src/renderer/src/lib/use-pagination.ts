import { useState } from 'react'

interface PaginationState<T> {
  /** 当前页码（已对越界做安全修正） */
  page: number
  pageCount: number
  /** 当前页的数据切片 */
  pageItems: T[]
  setPage: (page: number) => void
}

/**
 * 客户端分页：对已加载的完整列表按页切片。
 * 数据减少导致当前页越界时自动回退到最后一页，避免出现空页。
 */
export function usePagination<T>(items: T[], pageSize = 10): PaginationState<T> {
  const [page, setPage] = useState(1)
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  const safePage = Math.min(page, pageCount)
  const pageItems = items.slice((safePage - 1) * pageSize, safePage * pageSize)
  return { page: safePage, pageCount, pageItems, setPage }
}
