import { MenuPopupInput } from '@shared/ipc-schema'
import { BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import { openKnowledgeGraphWindow } from '../windows/knowledge-graph-window'

/**
 * 应用菜单：「编辑」与「工具」两组。
 * 窗口采用 titleBarStyle hidden + titleBarOverlay，原生菜单栏不再显示，
 * 菜单由渲染进程顶栏按钮触发 popup 弹出（见 popupAppMenu）。
 * 撤销/重做暂不绑定功能（编辑器接入撤销栈后再补），accelerator 仅用于展示快捷键。
 */

/** 菜单构建上下文：编辑菜单要操作弹出菜单的那个窗口，工具菜单要知道当前作品 */
interface MenuContext {
  window: BrowserWindow
  projectId: string | null
}

/** 开发者工具用独立窗口打开：内置 dock 会挤压写作区，切主题时也容易闪一下 */
function toggleDevTools(window: BrowserWindow): void {
  const { webContents } = window
  if (webContents.isDevToolsOpened()) {
    webContents.closeDevTools()
    return
  }
  webContents.openDevTools({ mode: 'detach' })
}

function buildEditMenuItems({ window }: MenuContext): MenuItemConstructorOptions[] {
  return [
    { label: '撤销', accelerator: 'CmdOrCtrl+Z' },
    { label: '重做', accelerator: 'CmdOrCtrl+Y' },
    { type: 'separator' },
    {
      label: '开发者工具',
      accelerator: 'CmdOrCtrl+Shift+I',
      click: () => toggleDevTools(window)
    }
  ]
}

function buildToolsMenuItems({ projectId }: MenuContext): MenuItemConstructorOptions[] {
  return [{ label: '知识图谱', click: () => openKnowledgeGraphWindow(projectId) }]
}

const MENU_BUILDERS: Record<
  MenuPopupInput['type'],
  (context: MenuContext) => MenuItemConstructorOptions[]
> = {
  edit: buildEditMenuItems,
  tools: buildToolsMenuItems
}

/** 标题栏 overlay 配色，与 styles/index.css 的 --background/--foreground 保持一致 */
const TITLE_BAR_COLORS = {
  light: { color: '#e5e7eb', symbolColor: '#0f172a' },
  dark: { color: '#1c2336', symbolColor: '#e2e8f0' }
} as const

export type TitleBarTheme = keyof typeof TITLE_BAR_COLORS

/** 顶栏菜单在指定窗口坐标处弹出（坐标由渲染进程按按钮位置计算，DIP） */
export function popupAppMenu(
  window: BrowserWindow,
  { x, y, type, projectId, callback }: MenuPopupInput & { callback?: () => void }
): void {
  const template = MENU_BUILDERS[type]({ window, projectId: projectId ?? null })
  const menu = Menu.buildFromTemplate(template)
  // popup 只接受整数坐标，按钮的 getBoundingClientRect 常带小数，传入会抛 conversion failure
  menu.popup({ window, x: Math.round(x), y: Math.round(y), callback })
}

/** 主题切换时同步 Windows 标题栏（窗口控制按钮区域）的底色与图标色 */
export function applyTitleBarTheme(window: BrowserWindow, theme: TitleBarTheme): void {
  if (process.platform !== 'win32') return
  window.setTitleBarOverlay(TITLE_BAR_COLORS[theme])
}
