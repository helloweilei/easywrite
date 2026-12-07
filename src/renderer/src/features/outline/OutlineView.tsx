import { PageShell } from '@renderer/components/ui/page-shell'
import { ConfirmDialog } from '@renderer/components/ui/confirm-dialog'
import { OutlineToolbar } from './OutlineToolbar'
import { OutlineTree } from './OutlineTree'
import { useOutlineEditor } from './hooks/use-outline-editor'

/**
 * 大纲视图（多层树）：总纲 / 卷 / 章 / 细纲。
 * 拖拽到节点上 = 移动到其同级之后；不同父时 = 成为该节点的最后一个子节点；
 * 同级排序亦可用上移/下移按钮。AI 生成仍产出章节级扁平大纲，可再手工分层。
 * 本组件只负责布局与串联，数据与操作在 useOutlineEditor。
 */
export function OutlineView() {
  const editor = useOutlineEditor()

  return (
    <PageShell
      title="章节大纲"
      description="总纲 / 卷 / 章 / 细纲的树形结构。拖拽节点可重排或换层级，章节节点可关联正文。"
      contentClassName="max-w-4xl"
      actions={
        <OutlineToolbar
          hasRoot={editor.rootNode !== null}
          hasNodes={editor.nodes.length > 0}
          generating={editor.generating}
          generatingChars={editor.generatingChars}
          onAddRoot={editor.addRoot}
          onAddVolume={editor.addVolume}
          onAddChapter={editor.addChapter}
          onGenerate={editor.generate}
        />
      }
    >
      {editor.error && <p className="mb-4 text-sm text-destructive">{editor.error}</p>}

      {editor.nodes.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
          还没有大纲。点击「AI 生成大纲」自动规划，或用上方按钮搭建总纲 / 卷 / 章节。
        </p>
      ) : (
        <OutlineTree editor={editor} />
      )}

      <ConfirmDialog
        open={editor.deleting !== null}
        onOpenChange={(open) => !open && editor.setDeleting(null)}
        title={`删除「${editor.deleting?.title ?? ''}」`}
        description="该节点及其全部子节点（卷/章/细纲）都会被移除。若已生成关联章节，章节正文会保留。"
        confirmText="删除节点"
        destructive
        onConfirm={editor.confirmRemove}
      />
    </PageShell>
  )
}
