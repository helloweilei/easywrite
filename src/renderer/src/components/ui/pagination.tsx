import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from './button'
import { cn } from '@renderer/lib/utils'

/** 列表分页阈值：超过该条数则分页展示 */
export const PAGE_SIZE = 10

interface PaginationProps {
  page: number
  pageCount: number
  onPageChange: (page: number) => void
  className?: string
}

/** 简单分页控件：上一页 / 页码信息 / 下一页（不足两页时不渲染） */
export function Pagination({ page, pageCount, onPageChange, className }: PaginationProps) {
  if (pageCount <= 1) return null
  return (
    <div className={cn('flex items-center justify-center gap-3', className)}>
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
        <ChevronLeft size={14} />
        上一页
      </Button>
      <span className="text-xs tabular-nums text-muted-foreground">
        第 {page} / {pageCount} 页
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={page >= pageCount}
        onClick={() => onPageChange(page + 1)}
      >
        下一页
        <ChevronRight size={14} />
      </Button>
    </div>
  )
}
