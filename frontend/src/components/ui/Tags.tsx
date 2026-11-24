/**
 * Tag building blocks: status tag coloured from the pick-list configuration (project / estimate status) and a level tag.
 */
import { Tag } from 'antd'
import type { ReactNode } from 'react'
import { useLookups } from '../../api/hooks'
import { levelColor } from '../../utils/colors'

/** Tag for a code from a lookup list (name and colour from brisk.lookups via /meta). */
export function LookupTag({ type, code }: { type: string; code: string | null | undefined }) {
  const entry = useLookups(type).find((lookup) => lookup.code === code)
  if (!code) return <span>—</span>
  return <Tag color={entry?.color ?? 'default'} className="!m-0">{entry?.name ?? code}</Tag>
}

/** ok / warn / bad tag (green / gold / red) with the given text. */
export function LevelTag({ level, children }: { level: 'ok' | 'warn' | 'bad'; children: ReactNode }) {
  return <Tag color={levelColor[level]} className="!m-0">{children}</Tag>
}
