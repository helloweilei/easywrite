import { useEffect, useState } from 'react'
import MDEditor from '@uiw/react-md-editor'
import { Wand2 } from 'lucide-react'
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
import { unwrap } from '@renderer/lib/ipc'
import { useThemeStore } from '@renderer/store/theme'
import type { Skill } from '@shared/types'

type PromptBlock = Pick<Skill, 'id' | 'name' | 'description' | 'prompt' | 'isBuiltin'>

export type { PromptBlock }

interface PromptBlockDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 片段类型：文风预设 / 写作技巧（决定调用哪组 IPC） */
  kind: 'style' | 'skill'
  /** 编辑目标；null 表示新建 */
  initial: PromptBlock | null
  /** 保存成功后回调（父组件刷新列表） */
  onSaved: (block: PromptBlock) => void
}

const KIND_LABEL = { style: '文风预设', skill: '写作技巧' } as const

/** 编辑器高度：弹窗放大后正文区留足空间，长指导文本更易编辑 */
const EDITOR_HEIGHT = 300

/** 新建 / 编辑文风预设与写作技巧的共用对话框；内置条目与自定义条目共用同一编辑入口 */
export function PromptBlockDialog({
  open,
  onOpenChange,
  kind,
  initial,
  onSaved
}: PromptBlockDialogProps) {
  const theme = useThemeStore((s) => s.theme)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [prompt, setPrompt] = useState('')
  const [error, setError] = useState<string | null>(null)

  // 打开时按编辑目标重置表单；关闭期间不清空，避免动画闪烁
  useEffect(() => {
    if (!open) return
    setName(initial?.name ?? '')
    setDescription(initial?.description ?? '')
    setPrompt(initial?.prompt ?? '')
    setError(null)
  }, [open, initial])

  const save = async () => {
    const trimmedName = name.trim()
    const trimmedPrompt = prompt.trim()
    if (!trimmedName || !trimmedPrompt) {
      setError('名称与指导内容不能为空')
      return
    }
    try {
      const saved =
        kind === 'style'
          ? unwrap(
              await window.api.style.save({
                id: initial?.id,
                name: trimmedName,
                description: description.trim() || undefined,
                prompt: trimmedPrompt
              })
            )
          : unwrap(
              await window.api.skill.save({
                id: initial?.id,
                name: trimmedName,
                description: description.trim() || undefined,
                prompt: trimmedPrompt
              })
            )
      onSaved(saved as PromptBlock)
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {initial ? '编辑' : '新建'}
            {KIND_LABEL[kind]}
          </DialogTitle>
          <DialogDescription>
            {kind === 'style'
              ? '文风指导会注入每次生成的系统提示，控制整体语言风格。'
              : '写作技巧会作为写作指导注入生成的系统提示，可多个组合使用。'}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground">名称</span>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="如：冷峻悬疑 / 对话自然"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground">一句话说明（可选）</span>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="概括这条指导的侧重点，如在列表卡片上展示"
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground">指导内容（支持 Markdown）</span>
            {/* data-color-mode 驱动编辑器深浅配色，与全局主题保持一致 */}
            <div
              data-color-mode={theme}
              className="overflow-hidden rounded-md border border-input"
            >
              <MDEditor
                value={prompt}
                onChange={(value) => setPrompt(value ?? '')}
                preview="edit"
                height={EDITOR_HEIGHT}
                visibleDragbar={false}
                textareaProps={{
                  placeholder: '给 AI 的指导内容，如：语言简洁准确，多用短句，避免堆砌形容词……'
                }}
              />
            </div>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button onClick={() => void save()} disabled={!name.trim() || !prompt.trim()}>
            <Wand2 size={16} /> 保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
