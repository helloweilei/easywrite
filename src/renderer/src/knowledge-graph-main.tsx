import React from 'react'
import ReactDOM from 'react-dom/client'
import { KnowledgeGraphApp } from './features/knowledge-graph/KnowledgeGraphApp'
import './styles/index.css'
import './features/knowledge-graph/knowledge-graph.css'

// 知识图谱独立窗口入口：与主窗口共用样式令牌，但固定暗色主题（html 上已带 dark class）
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <KnowledgeGraphApp />
  </React.StrictMode>
)
