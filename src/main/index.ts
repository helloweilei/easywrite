import { app, BrowserWindow, protocol, shell } from 'electron'
import { join } from 'node:path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { LIBRARY_ASSET_SCHEME } from '@shared/library'
import { registerIpcHandlers } from './ipc'
import { closeDatabase } from './db'
import { handleLibraryAssetRequest } from './services/library-assets'
import { loadRendererPage } from './windows/renderer-page'

/**
 * 是否在启动时自动打开 DevTools，默认关闭。
 * 打开瞬间 DevTools 前端会向渲染进程请求 Autofill 域命令（Electron 未实现该域），
 * 终端因此打印 `Autofill.enable / setAddresses ... -32601` 两条 ERROR——纯噪音，不影响运行，
 * 但每次启动都会出现。需要调试时按 F12 打开，或设 ELECTRON_DEVTOOLS=1 让启动即打开。
 */
const devToolsAutoOpen = is.dev && process.env['ELECTRON_DEVTOOLS'] === '1'

// 必须在 app ready 之前声明自定义协议为特权协议，渲染进程才能通过它加载资料库粘贴的本地图片
protocol.registerSchemesAsPrivileged([
  {
    scheme: LIBRARY_ASSET_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true }
  }
])

/** 创建主窗口：统一窗口尺寸、安全偏好与开发/生产加载策略 */
function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    show: false,
    // 隐藏原生标题栏，改用系统 Window Controls Overlay：窗口控制按钮叠加在网页顶端，
    // 配合渲染进程自绘顶栏实现「编辑菜单直接展示在窗口最顶端」；
    // overlay 初始为亮色配色，主题切换时由渲染进程经 window:setTheme 调 applyTitleBarTheme 同步
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#ffffff', symbolColor: '#0f172a', height: 36 },
    title: 'EasyWrite',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // 安全红线：开启上下文隔离、关闭 node 集成；sandbox 关闭以便 preload 使用 node 模块
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
    // detach 模式独立成窗，不挤压写作区
    if (devToolsAutoOpen) mainWindow.webContents.openDevTools({ mode: 'detach' })
  })

  // 外部链接交给系统浏览器，避免应用内跳转到不可信页面
  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // 主窗口是应用本体：关闭它时一并关闭知识图谱等附属窗口，避免进程残留一个孤立的工具窗口
  mainWindow.on('closed', () => {
    for (const window of BrowserWindow.getAllWindows()) window.close()
  })

  loadRendererPage(mainWindow, 'index')
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.easywrite.app')

  // 开发环境保留 F12 等窗口快捷键
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  registerIpcHandlers()
  protocol.handle(LIBRARY_ASSET_SCHEME, handleLibraryAssetRequest)
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  closeDatabase()
  if (process.platform !== 'darwin') app.quit()
})
