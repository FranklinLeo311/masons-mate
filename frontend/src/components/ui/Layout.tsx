/**
 * Page layout pieces: the page / panel header row and the flexible spacer that pushes actions to the right.
 */
import { Typography } from 'antd'
import type { ReactNode } from 'react'

/** Empty flex item that takes the free space in a flex row (pushes what follows to the right). */
export function Spacer() {
  return <div className="flex-1" />
}

interface PageHeaderProps {
  /** Heading text (rendered as an h4 without margins). */
  title: ReactNode
  /** Shown before the title (icon, back button...). */
  prefix?: ReactNode
  /** Shown right after the title (tags, counts, secondary text...). */
  meta?: ReactNode
  /** Right-aligned actions; a spacer is inserted before them. */
  extra?: ReactNode
  /** Extra classes on the row; defaults to "gap-3". */
  className?: string
}

/** Header row of a page: optional prefix, h4 title, meta, then right-aligned actions. On narrow screens the actions
 *  wrap onto the next line instead of squeezing the title (which never breaks inside a word). */
export function PageHeader({ title, prefix, meta, extra, className = 'gap-3' }: PageHeaderProps) {
  return (
    <div className={`flex flex-wrap items-center gap-y-2 ${className}`}>
      {prefix}
      <Typography.Title level={4} className="!m-0 max-w-full truncate">{title}</Typography.Title>
      {meta}
      {extra !== undefined && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{extra}</div>}
    </div>
  )
}
