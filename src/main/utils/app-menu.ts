import { MenuPopupInput } from '@shared/ipc-schema'
import { BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'

/**
 * 应用菜单：目前仅「编辑」菜单（撤销 / 重做）。
 * 窗口采用 titleBarStyle hidden + titleBarOverlay，原生菜单栏不再显示，
 * 菜单由渲染进程顶栏按钮触发 popup 弹出（见 popupAppMenu）。
 * 撤销/重做暂不绑定功能（编辑器接入撤销栈后再补），accelerator 仅用于展示快捷键。
 */
const EDIT_MENU_ITEMS: MenuItemConstructorOptions[] = [
  { label: '撤销', accelerator: 'CmdOrCtrl+Z' },
  { label: '重做', accelerator: 'CmdOrCtrl+Y' }
]

const MenuItemsByType = {
  edit: EDIT_MENU_ITEMS
} as const

/** 标题栏 overlay 配色，与 styles/index.css 的 --background/--foreground 保持一致 */
const TITLE_BAR_COLORS = {
  light: { color: '#e5e7eb', symbolColor: '#0f172a' },
  dark: { color: '#1c2336', symbolColor: '#e2e8f0' }
} as const

export type TitleBarTheme = keyof typeof TITLE_BAR_COLORS

/** 编辑菜单在指定窗口坐标处弹出（坐标由渲染进程按按钮位置计算，DIP） */
export function popupAppMenu(
  window: BrowserWindow,
  { x, y, type, callback }: MenuPopupInput & { callback?: () => void }
): void {
  const menu = Menu.buildFromTemplate(MenuItemsByType[type])
  menu.popup({ window, x, y, callback })
}

/** 主题切换时同步 Windows 标题栏（窗口控制按钮区域）的底色与图标色 */
export function applyTitleBarTheme(window: BrowserWindow, theme: TitleBarTheme): void {
  if (process.platform !== 'win32') return
  window.setTitleBarOverlay(TITLE_BAR_COLORS[theme])
}
