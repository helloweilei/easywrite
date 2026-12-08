import type { KgNodeType } from '@shared/knowledge-graph'

// 知识图谱的可视化配色：这是数据可视化的「类别色」，不属于界面主题令牌，
// 3D 场景与图例 / 列表的类型色点共用这一份，保证同一类型在任何位置颜色一致。

export const KG_TYPE_COLORS: Record<KgNodeType, string> = {
  character: '#60a5fa',
  faction: '#a78bfa',
  location: '#34d399',
  item: '#fbbf24',
  event: '#f472b6',
  clue: '#fb7185',
  concept: '#2dd4bf'
}

/** 3D 场景的环境色：深空背景、雾、星尘、网格 */
export const SCENE_COLORS = {
  background: '#030712',
  fog: '#050b18',
  star: '#c7d2fe',
  grid: '#312e81',
  gridAccent: '#4f46e5',
  ring: '#22d3ee',
  pulse: '#e0f2fe'
} as const
