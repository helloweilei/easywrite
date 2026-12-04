import type { TagProps } from '@renderer/components/ui/tag'
import type { ProjectStatus, StartingPoint } from '@shared/types'

/** 写作状态展示元信息：统一标签文案与语义色 */
export const PROJECT_STATUS_META: Record<
  ProjectStatus,
  { label: string; variant: NonNullable<TagProps['variant']> }
> = {
  draft: { label: '草稿', variant: 'info' },
  completed: { label: '完结', variant: 'success' },
  abandoned: { label: '废弃', variant: 'danger' }
}

/** 写作状态选项列表（按常用顺序排列） */
export const PROJECT_STATUS_OPTIONS: { value: ProjectStatus; label: string }[] = [
  { value: 'draft', label: '草稿' },
  { value: 'completed', label: '完结' },
  { value: 'abandoned', label: '废弃' }
]

/** 作品起步方式选项（新建作品时选择） */
export const STARTING_POINT_OPTIONS: { value: StartingPoint; label: string }[] = [
  { value: 'auto', label: '一键托管' },
  { value: 'outline', label: '自建大纲' },
  { value: 'blank', label: '空白起步' }
]

/** 常见作品类型预设，支持快速点选与自定义补充 */
export const GENRE_PRESETS = [
  '玄幻',
  '仙侠',
  '都市',
  '科幻',
  '悬疑',
  '言情',
  '历史',
  '奇幻',
  '武侠',
  '轻小说',
  '游戏',
  '末世'
] as const

/** 单部作品最多可设置的类型标签数（与 zod 校验一致） */
export const MAX_GENRE_COUNT = 10
