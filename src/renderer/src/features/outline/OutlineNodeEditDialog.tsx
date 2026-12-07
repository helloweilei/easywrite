import { useEffect, useState } from 'react'
import MDEditor from '@uiw/react-md-editor'
import { Check } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { useThemeStore } from '@renderer/store/theme'
import type { OutlineNode } from '@shared/types'
import { OUTLINE_TYPE_META } from './outline-meta'

/** 编辑器高度：与写作技巧弹窗一致，长细纲也能一屏写完 */
const EDITOR_HEIGHT = 320

/** 不同层级的正文占位提示：按类型给出该写什么，避免用户面对空白无从下手 */
function outlineContentPlaceholder(type: OutlineNode['type']): string {
  if (type === 'beat') return '本条细纲：事件 / 冲突 / 钩子…'
  if (type === 'chapter') {
    return '本章细纲：核心事件、冲突、转折、结尾钩子…（也可以留空，用子细纲逐条描述）'
  }
  return '总纲 / 卷概述，可用 Markdown 写要点、列表与引用'
}

interface OutlineNodeEditDialogProps {
  open: boolean
  /** 编辑目标；null 表示未选中 */
  node: OutlineNode | null
  onOpenChange: (open: boolean) => void
  /** 保存成功返回 true；失败时弹窗保持打开，避免辛苦写的内容丢失 */
  onSave: (id: string, title: string, content: string) => Promise<boolean>
}

/**
 * 大纲节点独立编辑弹框：标题用单行输入，正文用 Markdown 编辑器（与「写作技巧」一致的编辑体验）。
 * 卡片里只做 3 行预览，长文编辑集中在弹窗内完成，避免行内编辑把树撑得很高。
 */
export function OutlineNodeEditDialog({
  open,
  node,
  onOpenChange,
  onSave
}: OutlineNodeEditDialogProps) {
  const theme = useThemeStore((state) => state.theme)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 每次打开都按目标节点重置，关闭期间不清空以免动画闪烁
  useEffect(() => {
    if (!open || !node) return
    setTitle(node.title)
    setContent(node.content)
    setSaving(false)
    setError(null)
  }, [open, node])

  const save = async (): Promise<void> => {
    if (!node || saving) return
    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      setError('标题不能为空')
      return
    }
    setSaving(true)
    setError(null)
    try {
      if (await onSave(node.id, trimmedTitle, content)) {
        onOpenChange(false)
      } else {
        setError('保存失败，请稍后重试')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>编辑{node ? OUTLINE_TYPE_META[node.type].label : '节点'}</DialogTitle>
          <DialogDescription>
            正文支持 Markdown（标题、列表、引用等），保存后在大纲卡片里按排版展示。
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground">标题</span>
            <Input
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="如：第一卷 · 劫起"
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground">正文（支持 Markdown）</span>
            {/* data-color-mode 驱动编辑器深浅配色，与全局主题保持一致 */}
            <div data-color-mode={theme} className="overflow-hidden rounded-md border border-input">
              <MDEditor
                value={content}
                onChange={(value) => setContent(value ?? '')}
                preview="edit"
                height={EDITOR_HEIGHT}
                visibleDragbar={false}
                textareaProps={{
                  placeholder: node ? outlineContentPlaceholder(node.type) : ''
                }}
              />
            </div>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" disabled={saving} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button disabled={saving || !title.trim()} onClick={() => void save()}>
            <Check size={16} /> 保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
