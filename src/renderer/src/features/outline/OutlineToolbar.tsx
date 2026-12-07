import { Layers, Plus, RefreshCw, ScrollText, Sparkles } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'

interface OutlineToolbarProps {
  /** 是否已有总纲：每本书唯一，已存在时不再显示「新增总纲」 */
  hasRoot: boolean
  /** 是否已有任意节点：决定生成按钮是「AI 生成」还是「重新生成」 */
  hasNodes: boolean
  generating: boolean
  /** 已接收字数：生成期间显示，避免只有转圈没有任何进度感 */
  generatingChars: number
  onAddRoot: () => void
  onAddVolume: () => void
  onAddChapter: () => void
  onGenerate: () => void
}

/** 大纲页头操作：手工搭建结构（总纲/卷/章节）与 AI 一键生成 */
export function OutlineToolbar({
  hasRoot,
  hasNodes,
  generating,
  generatingChars,
  onAddRoot,
  onAddVolume,
  onAddChapter,
  onGenerate
}: OutlineToolbarProps) {
  return (
    <>
      {!hasRoot && (
        <Button variant="outline" title="创建全书总纲（每本书唯一）" onClick={onAddRoot}>
          <ScrollText size={16} /> 新增总纲
        </Button>
      )}
      <Button
        variant="outline"
        title={hasRoot ? '在总纲下新增卷' : '顶层新增卷'}
        onClick={onAddVolume}
      >
        <Layers size={16} /> 新增卷
      </Button>
      <Button variant="outline" title="顶层新增章节节点" onClick={onAddChapter}>
        <Plus size={16} /> 新增章节
      </Button>
      <Button onClick={onGenerate} disabled={generating}>
        {generating ? (
          <>
            <RefreshCw size={16} className="animate-spin" />
            生成中{generatingChars > 0 ? ` ${generatingChars} 字` : '…'}
          </>
        ) : hasNodes ? (
          <>
            <RefreshCw size={16} /> 重新生成
          </>
        ) : (
          <>
            <Sparkles size={16} /> AI 生成大纲
          </>
        )}
      </Button>
    </>
  )
}
