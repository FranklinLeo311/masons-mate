/**
 * Feedback building blocks: empty state, loading spinner and the info / error alerts.
 */
import { Alert, Empty, Spin, type AlertProps, type EmptyProps } from 'antd'
import { LoadingIcon } from './icons'

/** "Nothing here" placeholder; `loading` swaps the picture for a large spinner icon. */
export function EmptyState({ loading, image, ...props }: EmptyProps & { loading?: boolean }) {
  return <Empty image={loading ? <LoadingIcon className="text-4xl" /> : image} {...props} />
}

/** Loading spinner: inline with a margin, or centred in the full available height (`fill`). */
export function LoadingState({ fill }: { fill?: boolean }) {
  if (fill) return <div className="flex h-full items-center justify-center"><Spin size="large" /></div>
  return <Spin className="m-10" />
}

/** Informational alert with icon. */
export function InfoAlert(props: AlertProps) {
  return <Alert type="info" showIcon {...props} />
}

/** Error alert with icon. */
export function ErrorAlert(props: AlertProps) {
  return <Alert type="error" showIcon {...props} />
}
