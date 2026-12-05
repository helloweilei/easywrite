import { BrowserWindow } from 'electron'
import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipc-channels'
import { menuPopupSchema, titleBarThemeSchema } from '@shared/ipc-schema'
import { applyTitleBarTheme, popupAppMenu } from '../utils/app-menu'
import { handle } from './shared'

/** 单窗口应用：取焦点窗口，无焦点（最小化等）时退化为首个窗口 */
const currentWindow = (): BrowserWindow | undefined =>
  BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]

/** 窗口 IPC：顶栏菜单弹出（含展开状态通知）与标题栏主题同步 */
export function registerWindowHandlers(): void {
  handle(IPC_CHANNELS.window.menuPopup, menuPopupSchema, ({ x, y, type }, event) => {
    const win = currentWindow()
    if (win) {
      event?.sender.send(IPC_EVENTS.menuPopupChanged, true)
      popupAppMenu(win, {
        x,
        y,
        type,
        callback: () => {
          event?.sender.send(IPC_EVENTS.menuPopupChanged, false)
        }
      })
    }
  })
  handle(IPC_CHANNELS.window.setTheme, titleBarThemeSchema, ({ mode }) => {
    const win = currentWindow()
    if (win) applyTitleBarTheme(win, mode)
  })
}
