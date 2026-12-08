import { ZodError } from 'zod'

// better-sqlite3 的常见错误码 -> 面向用户的中文提示。
// 原始错误仍由调用方（IPC 边界）记录日志，这里只负责把技术信息转成可读文案。
const SQLITE_ERROR_MESSAGES: Record<string, string> = {
  SQLITE_CONSTRAINT_UNIQUE: '数据已存在，请勿重复创建',
  SQLITE_CONSTRAINT_PRIMARYKEY: '数据主键冲突',
  SQLITE_CONSTRAINT_NOTNULL: '必填字段不能为空',
  SQLITE_CONSTRAINT_FOREIGNKEY: '关联数据不存在或已被删除',
  SQLITE_BUSY: '数据库正忙，请稍后重试',
  SQLITE_BUSY_SNAPSHOT: '数据库正忙，请稍后重试',
  SQLITE_READONLY: '数据库为只读，无法写入',
  SQLITE_CANTOPEN: '无法打开数据库文件',
  SQLITE_FULL: '磁盘空间不足',
  SQLITE_IOERR: '数据库读写失败，请检查磁盘',
  SQLITE_CORRUPT: '数据库文件已损坏'
}

/** 从异常中提取 SQLite 错误码（better-sqlite3 的 SqliteError 带 code 字段） */
function getSqliteCode(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code
    if (typeof code === 'string' && code.startsWith('SQLITE_')) return code
  }
  return undefined
}

/** 将底层异常转换为面向用户的中文提示；未识别的普通错误透出其 message */
export function toUserMessage(err: unknown): string {
  const code = getSqliteCode(err)
  if (code) return SQLITE_ERROR_MESSAGES[code] ?? '数据库操作失败'
  // zod 的 message 是整段 issues JSON，只取各条校验文案
  if (err instanceof ZodError) return err.issues.map((issue) => issue.message).join('；')
  if (err instanceof Error) return err.message
  return '未知错误'
}
