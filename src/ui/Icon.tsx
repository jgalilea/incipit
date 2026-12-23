/** Iconos de trazo recto (esquinas en inglete), los del boceto E. */
import type { Status } from '../lib/model'

const PATHS = {
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  chevron: <path d="m9 6 6 6-6 6" />,
  reading: (
    <>
      <path d="M3 6.5C5.5 5 8.5 5 12 7c3.5-2 6.5-2 9-.5V18c-2.5-1.5-5.5-1.5-9 .5-3.5-2-6.5-2-9-.5z" />
      <path d="M12 7v11.5" />
    </>
  ),
  toRead: <path d="M7 4h10v16l-5-4-5 4z" />,
  read: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  abandoned: <path d="M7 7l10 10M17 7 7 17" />,
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  list: <path d="M4 6h16M4 12h16M4 18h16" />,
  grid: <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />,
} as const

export type IconName = keyof typeof PATHS

const STROKE: Partial<Record<IconName, number>> = { reading: 1.8, toRead: 1.8, read: 2.2, chevron: 2.4 }

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={STROKE[name] ?? 2}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  )
}

export const statusIcon = (s: Status): IconName => s
