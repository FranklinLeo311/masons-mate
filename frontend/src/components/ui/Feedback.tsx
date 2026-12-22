/**
 * Feedback building blocks: empty state, loading spinner and the info / error alerts.
 */
import { Alert, Empty, type AlertProps, type EmptyProps } from 'antd'
import { LoadingIcon } from './icons'
import { BrickLoader } from './Motion'

/** "Nothing here" placeholder; `loading` swaps the picture for a large spinner icon. */
export function EmptyState({ loading, image, ...props }: EmptyProps & { loading?: boolean }) {
  return <Empty image={loading ? <LoadingIcon className="text-4xl" /> : image} {...props} />
}

/** Loading animation (bricks being laid): inline with a margin, or centred in the full available height (`fill`). */
export function LoadingState({ fill, label }: { fill?: boolean; label?: string }) {
  if (fill) return <div className="flex h-full items-center justify-center"><BrickLoader label={label} size={72} /></div>
  return <div className="flex justify-center p-10"><BrickLoader label={label} size={48} /></div>
}

/** Informational alert with icon. */
export function InfoAlert(props: AlertProps) {
  return <Alert type="info" showIcon {...props} />
}

/** Error alert with icon. */
export function ErrorAlert(props: AlertProps) {
  return <Alert type="error" showIcon {...props} />
}
