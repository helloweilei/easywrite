import { app } from 'electron'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'

const COVER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/

const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
}

/** 作品根目录：<userData>/projects/<projectId> */
export function projectDirPath(projectId: string): string {
  return join(app.getPath('userData'), 'projects', projectId)
}

function projectAssetsDir(projectId: string): string {
  return join(projectDirPath(projectId), 'assets')
}

function removeExistingCovers(assetsDir: string): void {
  if (!existsSync(assetsDir)) return
  for (const name of readdirSync(assetsDir)) {
    if (name.startsWith('cover.')) {
      unlinkSync(join(assetsDir, name))
    }
  }
}

/**
 * 保存作品封面到本地 assets 目录，返回相对于作品目录的路径（如 assets/cover.jpg）。
 * 传空串表示清除已有封面。
 */
export function saveProjectCover(projectId: string, dataUrl: string): string {
  const assetsDir = projectAssetsDir(projectId)
  removeExistingCovers(assetsDir)
  if (!dataUrl) return ''

  const match = COVER_DATA_URL_RE.exec(dataUrl)
  if (!match) throw new Error('封面图片格式不支持')

  const ext = match[1] === 'jpeg' ? 'jpg' : match[1]
  const fileName = `cover.${ext}`
  mkdirSync(assetsDir, { recursive: true })
  writeFileSync(join(assetsDir, fileName), Buffer.from(match[2], 'base64'))
  return `assets/${fileName}`
}

/** 读取作品封面为 data URL，受限于渲染端 CSP（img-src 'self' data:），避免 file:// 路径拦截 */
export function readProjectCoverDataUrl(projectId: string, coverPath: string): string {
  if (!coverPath) return ''
  const root = resolve(projectDirPath(projectId))
  const fullPath = resolve(root, coverPath)
  const rel = relative(root, fullPath)
  if (!rel || rel.startsWith('..') || !existsSync(fullPath)) return ''

  const mime = EXT_TO_MIME[extname(fullPath).toLowerCase()]
  if (!mime) return ''
  return `data:${mime};base64,${readFileSync(fullPath).toString('base64')}`
}

/** 删除整个作品本地目录（章节正文与封面资源一并清理） */
export function deleteProjectDir(projectId: string): void {
  const dir = projectDirPath(projectId)
  if (existsSync(dir)) {
    rmSync(dir, { recursive: true, force: true })
  }
}
