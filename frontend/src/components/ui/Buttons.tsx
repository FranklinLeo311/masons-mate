/**
 * Button building blocks: refresh button, icon button with tooltip, and a button that runs
 * an API action with its own loading state and success / error toasts.
 */
import { Button, Tooltip, type ButtonProps } from 'antd'
import { useState, type ReactNode } from 'react'
import { useApiAction, type SuccessText } from '../../utils/notify'
import { NextIcon, PreviousIcon, RefreshIcon } from './icons'

/** Button with the refresh icon, spinning while `spinning` is true. */
export function RefreshButton({ spinning, ...props }: ButtonProps & { spinning?: boolean }) {
  return <Button icon={<RefreshIcon spin={spinning} />} {...props} />
}

/** Small round blue button with a chevron, used to expand / collapse a side panel (the menu, the fields panel).
 *  `pointsTo` is the direction the chevron points: 'left' or 'right'. */
export function PanelToggle({ pointsTo, label, onClick, className = '' }:
  { pointsTo: 'left' | 'right'; label: string; onClick: () => void; className?: string }) {
  return (
    <Tooltip title={label}>
      <button type="button" aria-label={label} onClick={onClick}
              className={`flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-primary text-[10px] text-white shadow-md transition-transform hover:scale-110 dark:border-neutral-900 ${className}`}>
        {pointsTo === 'left' ? <PreviousIcon /> : <NextIcon />}
      </button>
    </Tooltip>
  )
}

/** Icon button (small by default) wrapped in a tooltip when `tooltip` is given. */
export function IconButton({ tooltip, size = 'small', ...props }: ButtonProps & { tooltip?: ReactNode }) {
  const button = <Button size={size} {...props} />
  return tooltip ? <Tooltip title={tooltip}>{button}</Tooltip> : button
}

interface ActionButtonProps<T> extends Omit<ButtonProps, 'onClick'> {
  /** Async work run on click; any error is shown as a toast. */
  action: () => Promise<T>
  /** Success toast text (fixed, or built from the action's result). */
  success?: SuccessText<T>
}

/** Button that runs an async action, shows a spinner while it runs and toasts the outcome. */
export function ActionButton<T>({ action, success, ...props }: ActionButtonProps<T>) {
  const runAction = useApiAction()
  const [running, setRunning] = useState(false)
  /** Runs the action with the loading state on. */
  const onClick = async () => {
    setRunning(true)
    try { await runAction(action, success) } finally { setRunning(false) }
  }
  return <Button loading={running} {...props} onClick={onClick} />
}
