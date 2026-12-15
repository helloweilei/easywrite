import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cn } from '@renderer/lib/utils'

// 输入控件共用样式：border-input 描边、text-foreground 文字、muted 占位、ring 聚焦，统一语义令牌
const baseField =
  'flex w-full rounded-md border border-input bg-transparent text-sm text-foreground shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50'

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return <input ref={ref} className={cn(baseField, 'h-9 px-3', className)} {...props} />
  }
)

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(baseField, 'px-3 py-2', className)} {...props} />
}
