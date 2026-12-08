import type { KgNodeType } from '@shared/knowledge-graph'

// 3D 场景与 React 层之间的数据契约：场景只认这些精简结构，不直接依赖 IPC 领域对象。

export interface SceneNode {
  id: string
  name: string
  type: KgNodeType
  /** 关系数，决定节点大小 */
  degree: number
}

export interface SceneEdge {
  id: string
  sourceId: string
  targetId: string
  relation: string
}

/** 节点 / 关系的强调状态：active 高亮，dim 变暗作背景，hidden 不显示 */
export type NodeEmphasis = 'normal' | 'active' | 'dim' | 'hidden'

export interface GraphSceneCallbacks {
  /** 单击节点（空白处单击传 null，表示取消选中） */
  onSelect: (nodeId: string | null) => void
  /** 双击节点：请求定位 */
  onActivate: (nodeId: string) => void
}
