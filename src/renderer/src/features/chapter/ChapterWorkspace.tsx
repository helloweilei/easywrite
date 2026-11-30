import { useAppStore } from '@renderer/store/app'
import { countWords } from '@renderer/lib/format'
import { ChapterList } from './ChapterList'
import { ChapterHeader } from './ChapterHeader'
import { ChapterAiToolbar } from './ChapterAiToolbar'
import { ChapterStatusBar } from './ChapterStatusBar'
import { ChapterEditor } from './ChapterEditor'
import { EditorStatusBar } from './EditorStatusBar'
import { ContextPanel } from './ContextPanel'
import { VersionHistoryDialog } from './VersionHistoryDialog'
import {
  ContinueChapterDialog,
  GenerateChapterDialog,
  RewriteChapterDialog
} from './ChapterAiDialogs'
import { useChapterWorkspace } from './hooks/use-chapter-workspace'

/**
 * 章节工作区：左侧章节列表 + 右侧阅读/编辑。
 * 默认只读；显式「编辑」进入编辑模式（第三方 Markdown 编辑器），
 * AI 生成/续写/改写等修改操作仅在编辑模式下出现，且带说明与确认。
 * 本组件只负责组合与布局，状态与副作用集中在 useChapterWorkspace。
 */
export function ChapterWorkspace() {
  const projectId = useAppStore((state) => state.projectId)
  const { chapter, editor, generation, panels } = useChapterWorkspace(projectId)
  const settings = generation.settings

  return (
    <div className="flex h-full">
      <ChapterList
        groups={chapter.groups}
        currentId={chapter.currentId}
        onOpen={(id) => void chapter.open(id)}
        onManualCreate={(title) => chapter.create(title)}
        onAiCreate={(title) => chapter.createWithAi(title)}
        onRemove={(target) => void chapter.remove(target)}
        onExportChapter={(format) => void chapter.exportChapter(format)}
        onExportBook={(format) => void chapter.exportBook(format)}
        onImport={() => void chapter.importChapters()}
      />

      {/* 阅读 / 编辑区 + 可选上下文面板 */}
      <div className="flex min-w-0 flex-1">
        {/* overflow-hidden 兜底：任何子元素意外超出列宽时被裁切，而不是画到右侧面板上；
            最小宽度保证工具栏仍有可用空间，空间不足时由右侧面板收缩让位 */}
        <div className="flex min-w-[280px] flex-1 flex-col overflow-hidden">
          {chapter.currentId ? (
            <>
              <ChapterHeader
                chapterNumber={chapter.currentNumber}
                title={chapter.title}
                editing={chapter.editing}
                saved={chapter.saved}
                notice={chapter.notice}
                wordCount={countWords(chapter.content)}
                streaming={generation.streaming}
                contextOpen={panels.contextOpen}
                onTitleChange={chapter.setTitle}
                onStartEdit={chapter.startEdit}
                onCancelEdit={chapter.cancelEdit}
                onSave={() => void chapter.save()}
                onStop={generation.stop}
                onToggleContext={panels.toggleContext}
                onOpenHistory={() => panels.setHistoryOpen(true)}
              />

              {/* AI 工具条仅编辑态出现；生成过程中隐藏，避免与「停止」冲突 */}
              {chapter.editing && !generation.streaming && (
                <ChapterAiToolbar
                  stylePresetId={settings.stylePresetId}
                  skillIds={settings.skillIds}
                  hasSelection={editor.hasSelection}
                  contextOpen={panels.contextOpen}
                  onStyleChange={settings.setStylePresetId}
                  onSkillToggle={settings.toggleSkill}
                  onToggleContext={panels.toggleContext}
                  onOpenHistory={() => panels.setHistoryOpen(true)}
                  onRequestGenerate={() => generation.setGenerateOpen(true)}
                  onRequestContinue={() => generation.setContinueOpen(true)}
                  onRequestRewrite={() => generation.setRewriteOpen(true)}
                />
              )}

              <ChapterStatusBar
                error={chapter.error}
                streaming={generation.streaming}
                mode={generation.mode}
                partialRewrite={generation.partialRewrite}
              />

              <ChapterEditor
                content={chapter.content}
                editing={chapter.editing}
                selection={editor.selectionRange}
                readOnly={generation.streaming}
                containerRef={editor.containerRef}
                onContentChange={chapter.setContent}
                onSelectionChange={editor.selectText}
              />

              {/* 编辑器底部状态栏：选区状态与章字数，仅在写作（编辑）态显示 */}
              {chapter.editing && (
                <EditorStatusBar
                  content={chapter.content}
                  selectedText={editor.selectedText}
                  hasSelection={editor.hasSelection}
                />
              )}
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
              新建一个章节，或到「一键托管」让 AI 自动成书
            </div>
          )}
        </div>

        {panels.contextOpen && projectId && chapter.currentId && (
          <ContextPanel
            projectId={projectId}
            chapterId={chapter.currentId}
            selection={settings.contextSelection}
            onChange={settings.setContextSelection}
          />
        )}
      </div>

      <VersionHistoryDialog
        open={panels.historyOpen}
        onOpenChange={panels.setHistoryOpen}
        chapterId={chapter.currentId}
        onRestored={() => chapter.currentId && void chapter.open(chapter.currentId, true)}
      />

      <GenerateChapterDialog
        open={generation.generateOpen}
        onOpenChange={generation.setGenerateOpen}
        onConfirm={generation.confirmGenerate}
      />

      <ContinueChapterDialog
        open={generation.continueOpen}
        onOpenChange={generation.setContinueOpen}
        onConfirm={generation.confirmContinue}
      />

      <RewriteChapterDialog
        open={generation.rewriteOpen}
        onOpenChange={generation.setRewriteOpen}
        instruction={generation.rewriteInstruction}
        onInstructionChange={generation.setRewriteInstruction}
        selectedText={editor.selectedText}
        hasSelection={editor.hasSelection}
        onConfirm={generation.confirmRewrite}
      />
    </div>
  )
}
