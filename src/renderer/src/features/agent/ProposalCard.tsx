import { useState } from 'react'
import { BookPlus, Check, Copy, RefreshCw, Sparkles } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { formatWordCount } from '@renderer/lib/format'
import type { ProjectPrefill } from '@renderer/store/project-form'
import type { ProposalCard as ProposalCardData } from '@shared/types'
import { toCharacterSeeds, toWorldSeeds } from './proposal'

interface ProposalCardProps {
  card: ProposalCardData
  /** 用方案新建作品：整理成表单预填值后打开新建弹窗 */
  onCreate: (prefill: ProjectPrefill) => void
  /** 换一批：往输入框填一条「再给一版」的指令，不必重走问卷（B6） */
  onRefresh?: () => void
}

/**
 * 方案卡 -> 新建作品的预填值：首个书名候选作为书名、一句话简介作为简介，
 * 角色种子与世界观种子随项目一起落库（表单里不直接编辑，创建后可在对应页面继续打磨）。
 */
export function toProjectPrefill(card: ProposalCardData): ProjectPrefill {
  return {
    name: card.titleCandidates[0] ?? '',
    synopsis: card.logline,
    genre: card.genre,
    targetWords: card.targetWords,
    styleName: card.styleName,
    characterSeeds: toCharacterSeeds(card),
    worldSeeds: toWorldSeeds(card)
  }
}

/** 把方案卡整理成可复制的纯文本（便于贴到别处继续打磨） */
function toPlainText(card: ProposalCardData): string {
  const lines = [
    `书名候选：${card.titleCandidates.join(' / ')}`,
    card.genre.length > 0 ? `题材：${card.genre.join('、')}` : '',
    card.logline ? `简介：${card.logline}` : '',
    card.targetWords > 0 ? `目标字数：${card.targetWords}` : '',
    card.styleName ? `建议文风：${card.styleName}` : '',
    card.hook ? `开篇钩子：${card.hook}` : '',
    card.characters.length > 0
      ? `角色：${card.characters.map((item) => `${item.name}（${item.role}）`).join('、')}`
      : '',
    card.worldRules.length > 0 ? `世界观：${card.worldRules.join('；')}` : ''
  ]
  return lines.filter(Boolean).join('\n')
}

/**
 * 作品方案卡：向导的结构化产出。
 * 卡片只做展示与「用此方案新建」入口，真正的落库仍走用户确认的新建作品表单。
 */
export function ProposalCard({ card, onCreate, onRefresh }: ProposalCardProps) {
  const [copied, setCopied] = useState(false)

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(toPlainText(card))
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // 剪贴板不可用时静默失败，不影响卡片其它操作
    }
  }

  return (
    <div className="flex justify-start">
      <div className="w-full max-w-[92%] rounded-lg border border-border bg-card p-3 text-sm text-card-foreground shadow-sm">
        <div className="mb-2 flex items-center gap-1.5">
          <Sparkles size={14} className="shrink-0 text-primary" />
          <span className="font-medium">作品方案</span>
          {card.targetWords > 0 && (
            <span className="ml-auto text-xs text-muted-foreground">
              建议 {formatWordCount(card.targetWords)}
            </span>
          )}
        </div>

        <div className="flex flex-col gap-2.5">
          <section>
            <p className="mb-1 text-xs text-muted-foreground">书名候选</p>
            <ul className="flex flex-col gap-1">
              {card.titleCandidates.map((title) => (
                <li key={title} className="rounded-md bg-muted px-2 py-1 font-medium">
                  {title}
                </li>
              ))}
            </ul>
          </section>

          {card.genre.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {card.genre.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-secondary px-2 py-0.5 text-[11px] text-secondary-foreground"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          {card.logline && (
            <section>
              <p className="mb-1 text-xs text-muted-foreground">一句话简介</p>
              <p className="leading-relaxed">{card.logline}</p>
            </section>
          )}

          {card.styleName && (
            <p className="text-xs text-muted-foreground">
              建议文风：<span className="text-foreground">{card.styleName}</span>
            </p>
          )}

          {card.hook && (
            <section>
              <p className="mb-1 text-xs text-muted-foreground">开篇钩子（示例，尚未保存）</p>
              <p className="rounded-md border border-dashed border-border px-2 py-1.5 leading-relaxed text-muted-foreground">
                {card.hook}
              </p>
            </section>
          )}

          {card.characters.length > 0 && (
            <section>
              <p className="mb-1 text-xs text-muted-foreground">角色种子</p>
              <ul className="flex flex-col gap-1">
                {card.characters.map((character) => (
                  <li key={character.name} className="leading-relaxed">
                    <span className="font-medium">{character.name}</span>
                    <span className="text-muted-foreground"> · {character.role}</span>
                    {character.motivation && (
                      <span className="text-muted-foreground">：{character.motivation}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {card.worldRules.length > 0 && (
            <section>
              <p className="mb-1 text-xs text-muted-foreground">世界观种子</p>
              <ul className="list-inside list-disc leading-relaxed text-muted-foreground">
                {card.worldRules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="mt-3 flex items-center justify-end gap-2">
          {onRefresh && (
            <Button variant="ghost" size="sm" onClick={onRefresh}>
              <RefreshCw size={14} /> 换一批
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => void copy()}>
            {copied ? <Check size={14} /> : <Copy size={14} />} 复制
          </Button>
          <Button size="sm" onClick={() => onCreate(toProjectPrefill(card))}>
            <BookPlus size={14} /> 用此方案新建作品
          </Button>
        </div>
      </div>
    </div>
  )
}
