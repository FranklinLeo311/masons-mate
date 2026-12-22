/**
 * Text building blocks: secondary text, relative time with full-date tooltip, a label/value pair and the
 * big-figure tile used on take-off results.
 */
import { Tooltip, Typography } from 'antd'
import type { TextProps } from 'antd/es/typography/Text'
import type { ReactNode } from 'react'
import { fmtDateTime, fromNow } from '../../utils/format'
import { Pop } from './Motion'

/** Grey secondary text; `small` makes it extra small. */
export function SecondaryText({ small, className = '', ...props }: TextProps & { small?: boolean }) {
  return <Typography.Text type="secondary" className={`${small ? 'text-xs' : ''} ${className}`.trim()} {...props} />
}

/** Relative time ("3 hours ago") with the full local date and time in a tooltip. */
export function TimeAgo({ value }: { value?: string | null }) {
  return <Tooltip title={fmtDateTime(value)}>{fromNow(value)}</Tooltip>
}

/** Label above a value (detail cards). */
export function LabelValue({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wide opacity-55">{label}</div>
      <div className="truncate font-medium">{value}</div>
    </div>
  )
}

/** Large condensed result figure with a label above and a small note below; `accent` picks the left rule colour. */
export function Figure({ label, value, note, accent = 'brick' }: { label: ReactNode; value: ReactNode; note?: ReactNode; accent?: 'brick' | 'chalk' | 'muted' | 'ok' }) {
  const ruleColor = { brick: 'border-brick', chalk: 'border-chalk', muted: 'border-neutral-400', ok: 'border-emerald-700' }[accent]
  return (
    <div className={`min-w-0 border-l-4 pl-3 ${ruleColor}`}>
      <div className="figure-label">{label}</div>
      <div className="figure"><Pop watch={typeof value === 'string' || typeof value === 'number' ? value : undefined}>{value}</Pop></div>
      {note && <div className="num text-xs opacity-60">{note}</div>}
    </div>
  )
}

/** Responsive row of Figures (wraps to two columns / one column on narrow screens). */
export function FigureRow({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-4">{children}</div>
}
