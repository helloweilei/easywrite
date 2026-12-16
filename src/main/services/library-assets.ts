import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { LIBRARY_ASSET_SCHEME, LIBRARY_IMAGE_MAX_BYTES } from '@shared/library'

// 资料库图片素材：粘贴的位图写入 userData/library-assets，正文通过自定义协议引用。
// 协议只放行纯文件名与图片扩展名，避免被拼出目录穿越路径。

const ASSET_HOST = 'asset'
const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
}
const ASSET_FILE_NAME_PATTERN = /^[a-zA-Z0-9-]+\.(png|jpe?g|webp|gif)$/i

function assetsDirectory(): string {
  const directory = join(app.getPath('userData'), 'library-assets')
  if (!existsSync(directory)) mkdirSync(directory, { recursive: true })
  return directory
}

/** 保存 base64 图片并返回可在 Markdown 中引用的本地协议地址 */
export function saveLibraryImage(dataUrl: string): string {
  const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i.exec(dataUrl)
  if (!match) throw new Error('仅支持 PNG / JPEG / WebP / GIF 图片')
  const rawType = match[1].toLowerCase()
  const extension = rawType === 'jpeg' ? 'jpg' : rawType
  const buffer = Buffer.from(match[2], 'base64')
  if (buffer.byteLength === 0) throw new Error('图片内容为空')
  if (buffer.byteLength > LIBRARY_IMAGE_MAX_BYTES) throw new Error('图片过大，单张不能超过 10MB')
  const fileName = `${randomUUID()}.${extension}`
  writeFileSync(join(assetsDirectory(), fileName), buffer)
  return `${LIBRARY_ASSET_SCHEME}://${ASSET_HOST}/${fileName}`
}

/** 自定义协议处理器：按文件名读取本地图片素材 */
export function handleLibraryAssetRequest(request: Request): Response {
  let url: URL
  try {
    url = new URL(request.url)
  } catch {
    return new Response('Not Found', { status: 404 })
  }
  const fileName = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
  if (url.hostname !== ASSET_HOST || !ASSET_FILE_NAME_PATTERN.test(fileName)) {
    return new Response('Not Found', { status: 404 })
  }
  const filePath = join(assetsDirectory(), fileName)
  if (!existsSync(filePath)) return new Response('Not Found', { status: 404 })
  return new Response(readFileSync(filePath), {
    headers: { 'content-type': MIME_TYPES[extname(fileName).toLowerCase()] ?? 'application/octet-stream' }
  })
}
