import { useState } from 'react'
import { GitMerge, Replace, Sparkles } from 'lucide-react'
import type { KgImportMode } from '@shared/knowledge-graph'
import { Button } from '@renderer/components/ui/button'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { Textarea } from '@renderer/components/ui/input'
import { cn } from '@renderer/lib/utils'
import type { GraphActions } from '../hooks/use-graph-actions'
import { useKnowledgeGraphStore } from '../store'
import { EdgeFormDialog } from './EdgeFormDialog'
import { NodeFormDialog } from './NodeFormDialog'

const INSTRUCTION_MAX = 500

/** 弹窗宿主：按 store 中的 dialog 状态渲染对应弹窗，同一时刻只有一个 */
export function GraphDialogs({ actions }: { actions: GraphActions }) {
  const dialog = useKnowledgeGraphStore((state) => state.dialog)
  const nodes = useKnowledgeGraphStore((state) => state.graph.nodes)
  const closeDialog = useKnowledgeGraphStore((state) => state.closeDialog)
  if (!dialog) return null

  switch (dialog.kind) {
    case 'node':
      return <NodeFormDialog node={dialog.node} actions={actions} onClose={closeDialog} />
    case 'edge':
      return (
        <EdgeFormDialog anchorId={dialog.sourceId} edge={dialog.edge} actions={actions} onClose={closeDialog} />
      )
    case 'ai-build':
      return (
        <AiPromptDialog
          title="AI 构建知识图谱"
          description="AI 会通读作品的世界观、角色与大纲，抽取人物、势力、地点、物品、事件与线索，并梳理它们之间的关系。结果按名称合并进现有图谱，不会覆盖已有内容。"
          placeholder="可选：侧重点，如「重点梳理主角阵营的人际关系」"
          onSubmit={(instruction) => {
            closeDialog()
            void actions.aiBuild(instruction)
          }}
          onClose={closeDialog}
        />
      )
    case 'ai-expand': {
      const node = nodes.find((item) => item.id === dialog.nodeId)
      return (
        <AiPromptDialog
          title={`AI 扩展「${node?.name ?? ''}」`}
          description="围绕该节点推演 3~8 个尚未出现的关联实体（伏笔、物品、地点、人物等）及其关系，扩展后自动进入以它为中心的探索视图。"
          placeholder="可选：扩展方向，如「补充他的身世之谜相关线索」"
          onSubmit={(instruction) => {
            closeDialog()
            void actions.aiExpand(dialog.nodeId, instruction)
          }}
          onClose={closeDialog}
        />
      )
    }
    case 'import':
      return (
        <ImportDialog
          onSubmit={(mode) => {
            closeDialog()
            void actions.importFile(mode)
          }}
          onClose={closeDialog}
        />
      )
    case 'delete-node': {
      const node = nodes.find((item) => item.id === dialog.nodeId)
      return (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && closeDialog()}
          destructive
          title={`删除节点「${node?.name ?? ''}」？`}
          description="与它相连的所有关系也会一并删除，且无法撤销。"
          confirmText="删除"
          onConfirm={() => void actions.removeNode(dialog.nodeId)}
        />
      )
    }
  }
}

interface AiPromptDialogProps {
  title: string
  description: string
  placeholder: string
  onSubmit: (instruction?: string) => void
  onClose: () => void
}

function AiPromptDialog({ title, description, placeholder, onSubmit, onClose }: AiPromptDialogProps) {
  const [instruction, setInstruction] = useState('')
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles size={16} className="text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Textarea
            autoFocus
            rows={3}
            value={instruction}
            maxLength={INSTRUCTION_MAX}
            onChange={(event) => setInstruction(event.target.value)}
            placeholder={placeholder}
          />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button onClick={() => onSubmit(instruction.trim() || undefined)}>开始</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const IMPORT_OPTIONS: { mode: KgImportMode; title: string; detail: string; icon: typeof GitMerge }[] = [
  {
    mode: 'merge',
    title: '合并到现有图谱',
    detail: '同名节点会复用并补全空描述，重复关系自动跳过。',
    icon: GitMerge
  },
  {
    mode: 'replace',
    title: '替换现有图谱',
    detail: '先清空当前作品的全部节点与关系，再导入文件内容。',
    icon: Replace
  }
]

function ImportDialog({
  onSubmit,
  onClose
}: {
  onSubmit: (mode: KgImportMode) => void
  onClose: () => void
}) {
  const [mode, setMode] = useState<KgImportMode>('merge')
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>导入知识图谱</DialogTitle>
          <DialogDescription>选择由 EasyWrite 导出的 JSON 文件（可来自其他作品或其他设备）。</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-2">
          {IMPORT_OPTIONS.map(({ mode: option, title, detail, icon: Icon }) => (
            <button
              key={option}
              type="button"
              onClick={() => setMode(option)}
              className={cn(
                'flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                option === mode ? 'border-primary bg-primary/10' : 'border-border hover:border-primary/50'
              )}
            >
              <Icon
                size={18}
                className={cn('mt-0.5 shrink-0', option === 'replace' ? 'text-destructive' : 'text-primary')}
              />
              <span>
                <span className="block text-sm font-medium">{title}</span>
                <span className="block text-xs text-muted-foreground">{detail}</span>
              </span>
            </button>
          ))}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant={mode === 'replace' ? 'destructive' : 'primary'} onClick={() => onSubmit(mode)}>
            选择文件…
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
