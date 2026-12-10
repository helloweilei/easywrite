import { BrowserWindow, shell } from 'electron'
import { join } from 'node:path'
import { IPC_EVENTS } from '@shared/ipc-channels'
import { loadRendererPage } from './renderer-page'

/**
 * 知识图谱窗口的固定配色：图谱是科技感暗色场景，不跟随应用亮 / 暗主题切换，
 * 背景色在页面加载前就生效，避免打开瞬间白屏闪烁。
 */
const GRAPH_WINDOW_COLORS = {
  background: '#030712',
  titleBar: '#050b18',
  symbol: '#a5b4fc'
} as const

/** 全局只保留一个知识图谱窗口：重复打开时聚焦并切换作品，而不是越开越多 */
let graphWindow: BrowserWindow | null = null

/**
 * 打开（或聚焦）知识图谱窗口。
 * 工具菜单不带作品，此时窗口回到「通用图谱」（不关联作品）；
 * 从作品页进入则带上 projectId，窗口已打开时切换作用域而非新开窗口。
 */
export function openKnowledgeGraphWindow(projectId?: string | null): void {
  if (graphWindow && !graphWindow.isDestroyed()) {
    if (graphWindow.isMinimized()) graphWindow.restore()
    graphWindow.focus()
    // 传 null 也要下发：用户在顶栏选过作品后，再从工具菜单进入应回到通用图谱
    graphWindow.webContents.send(IPC_EVENTS.knowledgeGraphOpenProject, {
      projectId: projectId ?? null
    })
    return
  }

  const window = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'EasyWrite · 知识图谱',
    backgroundColor: GRAPH_WINDOW_COLORS.background,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: GRAPH_WINDOW_COLORS.titleBar,
      symbolColor: GRAPH_WINDOW_COLORS.symbol,
      height: 40
    },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // 与主窗口相同的安全红线：上下文隔离、禁用 node 集成
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  graphWindow = window

  window.on('ready-to-show', () => window.show())
  window.on('closed', () => {
    graphWindow = null
  })
  window.webContents.setWindowOpenHandler((details) => {
    if (details.url.startsWith('https://') || details.url.startsWith('http://')) {
    void shell.openExternal(details.url)
  }
    return { action: 'deny' }
  })

  loadRendererPage(window, 'knowledge-graph', projectId ? { projectId } : {})
}
