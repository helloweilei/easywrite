import { Download } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import type { LibraryExportFormat } from '@shared/library'

const EXPORT_OPTIONS: { format: LibraryExportFormat; label: string }[] = [
  { format: 'md', label: '导出为 Markdown (.md)' },
  { format: 'txt', label: '导出为纯文本 (.txt)' },
  { format: 'html', label: '导出为 HTML 网页 (.html)' }
]

interface LibraryExportMenuProps {
  disabled?: boolean
  onExport: (format: LibraryExportFormat) => void
}

/** 单篇笔记导出菜单：Markdown / 纯文本 / HTML */
export function LibraryExportMenu({ disabled = false, onExport }: LibraryExportMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" title="导出笔记" disabled={disabled}>
          <Download size={16} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {EXPORT_OPTIONS.map((option) => (
          <DropdownMenuItem key={option.format} onSelect={() => onExport(option.format)}>
            {option.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
