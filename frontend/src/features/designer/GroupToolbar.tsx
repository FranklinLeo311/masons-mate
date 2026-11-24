/**
 * Floating mini-toolbar over the plan when walls / labels are selected: rotate, flip, duplicate, copy, join, extract
 * to a new design and delete, each with its keyboard shortcut in the tooltip. Pure presentation; the page does the work.
 */
import { Button, Tooltip } from 'antd'
import { memo, type ReactNode } from 'react'
import { CopyIcon, DeleteIcon } from '../../components/ui'
import { DuplicateIcon, ExtractIcon, FlipHorizontalIcon, FlipVerticalIcon, JoinIcon, RotateIcon } from './icons'

export type GroupAction = 'rotate' | 'flipHorizontal' | 'flipVertical' | 'duplicate' | 'copy' | 'join' | 'extract' | 'delete'

interface GroupToolbarProps {
  count: number
  canJoin: boolean
  readOnly: boolean
  onAction: (action: GroupAction) => void
}

/** One icon button with a tooltip naming the shortcut. */
function ToolButton({ title, icon, onClick, disabled, danger }: { title: string; icon: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return <Tooltip title={title}><Button size="small" type="text" icon={icon} onClick={onClick} disabled={disabled} danger={danger} aria-label={title} /></Tooltip>
}

/** The selection toolbar. */
function GroupToolbar({ count, canJoin, readOnly, onAction }: GroupToolbarProps) {
  return (
    <div className="pointer-events-auto flex items-center gap-1 rounded-lg bg-[var(--ant-color-bg-elevated)] px-2 py-1 shadow-md" role="toolbar" aria-label="Selection actions">
      <span className="whitespace-nowrap px-1 text-xs font-semibold opacity-70">{count} selected</span>
      <ToolButton title="Rotate 90° (R)" icon={<RotateIcon />} disabled={readOnly} onClick={() => onAction('rotate')} />
      <ToolButton title="Flip left-right (F)" icon={<FlipHorizontalIcon />} disabled={readOnly} onClick={() => onAction('flipHorizontal')} />
      <ToolButton title="Flip top-bottom (Shift+F)" icon={<FlipVerticalIcon />} disabled={readOnly} onClick={() => onAction('flipVertical')} />
      <ToolButton title="Duplicate (Ctrl+D)" icon={<DuplicateIcon />} disabled={readOnly} onClick={() => onAction('duplicate')} />
      <ToolButton title="Copy (Ctrl+C) — paste on any floor or design with Ctrl+V" icon={<CopyIcon />} onClick={() => onAction('copy')} />
      <ToolButton title={canJoin ? 'Join into one wall (J)' : 'Join (J): select walls in one straight line, same brick and height'} icon={<JoinIcon />} disabled={readOnly || !canJoin} onClick={() => onAction('join')} />
      <ToolButton title="Extract to a new design…" icon={<ExtractIcon />} disabled={readOnly} onClick={() => onAction('extract')} />
      <ToolButton title="Delete (Del)" icon={<DeleteIcon />} disabled={readOnly} danger onClick={() => onAction('delete')} />
    </div>
  )
}

export default memo(GroupToolbar)
