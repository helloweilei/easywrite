import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** 合并 Tailwind 类名并自动处理冲突（如后面的 px-4 覆盖前面的 px-2） */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}
