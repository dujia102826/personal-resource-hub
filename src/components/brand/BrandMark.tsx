/**
 * PRH 3.1 品牌标识（临时资产，未定稿）
 *
 * 方向：白色小海豹团子 + 科技蓝圆角方形底 + 右上角小黄星。
 * 说明：本轮以 SVG 手工绘制，作为开发期临时品牌资产使用；
 * 正式图标需要独立导出多尺寸（含透明边距）后再替换，不得直接裁切候选图。
 */

interface BrandMarkProps {
  /** 视觉尺寸，单位 px（正方形） */
  size?: number
  /** 是否显示右上角小星星 */
  star?: boolean
  className?: string
  /** 装饰性使用时设为 true，跳过无障碍朗读 */
  decorative?: boolean
  title?: string
}

const BLUE = '#5275E5'
const BLUE_DEEP = '#3D5CC9'
const STAR = '#FBBF24'

export default function BrandMark({
  size = 32,
  star = true,
  className,
  decorative = false,
  title = 'PRH 小海豹团子',
}: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role={decorative ? 'presentation' : 'img'}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : title}
      className={className}
      focusable="false"
    >
      {!decorative && <title>{title}</title>}
      {/* 科技蓝圆角方形底 */}
      <rect x="2" y="2" width="60" height="60" rx="17" fill={BLUE} />
      <rect x="2" y="2" width="60" height="60" rx="17" fill={BLUE_DEEP} opacity="0.35" />
      {/* 小海豹身体（团子造型） */}
      <ellipse cx="32" cy="37.5" rx="16.5" ry="15" fill="#FFFFFF" />
      {/* 头部与身体之间的一体感：肩膀 */}
      <path
        d="M15.5 37.5c0-8.6 7.4-15.5 16.5-15.5s16.5 6.9 16.5 15.5c0 8.6-7.4 15-16.5 15s-16.5-6.4-16.5-15Z"
        fill="#FFFFFF"
      />
      {/* 前鳍 */}
      <ellipse cx="17.6" cy="43.6" rx="3.4" ry="5.2" fill="#FFFFFF" transform="rotate(-18 17.6 43.6)" />
      <ellipse cx="46.4" cy="43.6" rx="3.4" ry="5.2" fill="#FFFFFF" transform="rotate(18 46.4 43.6)" />
      {/* 眼睛 */}
      <ellipse cx="25.4" cy="34.4" rx="2.15" ry="2.5" fill="#202938" />
      <ellipse cx="38.6" cy="34.4" rx="2.15" ry="2.5" fill="#202938" />
      <circle cx="26.1" cy="33.6" r="0.75" fill="#FFFFFF" />
      <circle cx="39.3" cy="33.6" r="0.75" fill="#FFFFFF" />
      {/* 鼻头与嘴角 */}
      <path
        d="M32 38.2c-1.35 0-2.35 0.72-2.35 1.6 0 0.9 1.05 1.65 2.35 1.65s2.35-0.75 2.35-1.65c0-0.88-1-1.6-2.35-1.6Z"
        fill="#202938"
      />
      <path
        d="M32 41.6v1.7M32 43.3c-0.9 1.05-2.2 1.2-3.05 0.55M32 43.3c0.9 1.05 2.2 1.2 3.05 0.55"
        stroke="#202938"
        strokeWidth="1.25"
        strokeLinecap="round"
        fill="none"
      />
      {/* 腮红 */}
      <ellipse cx="21.6" cy="40.4" rx="2.4" ry="1.35" fill="#5275E5" opacity="0.16" />
      <ellipse cx="42.4" cy="40.4" rx="2.4" ry="1.35" fill="#5275E5" opacity="0.16" />
      {/* 小黄星 */}
      {star && (
        <path
          d="M51.4 9.2l1.32 2.86 3.06 0.42-2.25 2.16 0.55 3.08-2.68-1.48-2.7 1.48 0.55-3.08-2.24-2.16 3.06-0.42 1.33-2.86Z"
          fill={STAR}
        />
      )}
    </svg>
  )
}

/** 空态插画：同一只小海豹的线面结合版本，用于列表/搜索无结果 */
export function SealEmptyArt({ size = 128 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size * 0.78}
      viewBox="0 0 160 124"
      role="presentation"
      aria-hidden="true"
      focusable="false"
    >
      <ellipse cx="80" cy="112" rx="46" ry="6" fill="var(--prh-line)" opacity="0.75" />
      <ellipse cx="80" cy="72" rx="42" ry="36" fill="var(--prh-surface)" stroke="var(--prh-line-strong)" strokeWidth="2" />
      <ellipse cx="40" cy="86" rx="9" ry="13" fill="var(--prh-surface)" stroke="var(--prh-line-strong)" strokeWidth="2" transform="rotate(-18 40 86)" />
      <ellipse cx="120" cy="86" rx="9" ry="13" fill="var(--prh-surface)" stroke="var(--prh-line-strong)" strokeWidth="2" transform="rotate(18 120 86)" />
      <ellipse cx="63" cy="66" rx="4.6" ry="5.4" fill="var(--prh-fg)" />
      <ellipse cx="97" cy="66" rx="4.6" ry="5.4" fill="var(--prh-fg)" />
      <circle cx="64.6" cy="64" r="1.5" fill="var(--prh-surface)" />
      <circle cx="98.6" cy="64" r="1.5" fill="var(--prh-surface)" />
      <ellipse cx="80" cy="76.5" rx="5.2" ry="3.6" fill="var(--prh-fg)" />
      <path
        d="M80 80.1v3.6M80 83.7c-2 2.2-4.8 2.6-6.6 1.2M80 83.7c2 2.2 4.8 2.6 6.6 1.2"
        stroke="var(--prh-fg)"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />
      <ellipse cx="52" cy="78" rx="5" ry="2.8" fill="var(--prh-brand)" opacity="0.22" />
      <ellipse cx="108" cy="78" rx="5" ry="2.8" fill="var(--prh-brand)" opacity="0.22" />
      <path d="M128 26l3.3 7.1 7.7 1.1-5.6 5.4 1.4 7.7-6.8-3.7-6.7 3.7 1.3-7.7-5.6-5.4 7.7-1.1L128 26Z" fill="var(--prh-favorite)" opacity="0.9" />
      <circle cx="34" cy="34" r="3.4" fill="var(--prh-brand)" opacity="0.55" />
      <circle cx="46" cy="22" r="2.2" fill="var(--prh-brand)" opacity="0.35" />
    </svg>
  )
}