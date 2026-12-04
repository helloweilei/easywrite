import { BrowserWindow, dialog, nativeImage } from 'electron'
import { extname } from 'node:path'

const MAX_COVER_WIDTH = 480
const MAX_COVER_HEIGHT = 640
const MAX_PNG_BYTES = 1_500_000
const MAX_DATA_URL_LENGTH = 2_800_000

/**
 * 弹出本地图片选择框，自动缩放到适合卡片展示的封面尺寸并转为 data URL 返回。
 * 用户取消返回 null。
 */
export async function pickCoverImage(): Promise<string | null> {
  const win = BrowserWindow.getFocusedWindow() ?? undefined
  const options: Electron.OpenDialogOptions = {
    title: '选择作品封面',
    properties: ['openFile'],
    filters: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
  }
  const result = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options)

  if (result.canceled || result.filePaths.length === 0) return null

  const filePath = result.filePaths[0]
  let image = nativeImage.createFromPath(filePath)
  if (image.isEmpty()) {
    throw new Error('无法读取该图片文件，请更换其他图片')
  }

  const { width, height } = image.getSize()
  if (width > MAX_COVER_WIDTH || height > MAX_COVER_HEIGHT) {
    const scale = Math.min(MAX_COVER_WIDTH / width, MAX_COVER_HEIGHT / height)
    image = image.resize({
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale))
    })
  }

  const isPng = extname(filePath).toLowerCase() === '.png'
  let mime = 'image/jpeg'
  let buffer: Buffer

  if (isPng) {
    const pngBuffer = image.toPNG()
    if (pngBuffer.length <= MAX_PNG_BYTES) {
      mime = 'image/png'
      buffer = pngBuffer
    } else {
      buffer = image.toJPEG(88)
    }
  } else {
    buffer = image.toJPEG(88)
  }

  const dataUrl = `data:${mime};base64,${buffer.toString('base64')}`
  if (dataUrl.length > MAX_DATA_URL_LENGTH) {
    throw new Error('封面图片过大，请选择更小的图片')
  }
  return dataUrl
}
