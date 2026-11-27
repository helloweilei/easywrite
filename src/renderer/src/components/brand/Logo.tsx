interface LogoProps {
  /** 徽标边长（px），正方形 */
  size?: number
  className?: string
}

/**
 * EasyWrite 品牌徽标：靛蓝→紫渐变圆角方底 + 朝下钢笔尖（含中缝与墨孔）。
 * 纯 SVG 矢量，任意尺寸清晰，暗/亮主题下均有辨识度。
 */
export function Logo({ size = 36, className }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={className}
      role="img"
      aria-label="EasyWrite"
    >
      <defs>
        <linearGradient
          id="ew-logo-gradient"
          x1="0"
          y1="0"
          x2="48"
          y2="48"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#6366F1" />
          <stop offset="1" stopColor="#A855F7" />
        </linearGradient>
      </defs>
      {/* 圆角方底 */}
      <rect x="2" y="2" width="44" height="44" rx="12" fill="url(#ew-logo-gradient)" />
      {/* 钢笔尖（朝下） */}
      <path d="M24 10 L31.5 22 L24 36 L16.5 22 Z" fill="#ffffff" />
      {/* 笔尖中缝 */}
      <path d="M24 21 L24 33.5" stroke="#7C5CF0" strokeWidth="1.6" strokeLinecap="round" />
      {/* 墨孔 */}
      <circle cx="24" cy="22" r="2.1" fill="#7C5CF0" />
    </svg>
  )
}
