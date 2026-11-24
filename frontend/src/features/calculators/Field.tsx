/**
 * Labelled input wrapper for the calculators (they are live forms, so no Ant Design Form state is needed).
 */
import type { ReactNode } from 'react'

/** Small label above one input. */
export function Field({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-3 flex min-w-0 flex-col gap-1">
      <span className="text-[13px] font-semibold opacity-70">{label}</span>
      {children}
      {hint && <span className="text-xs opacity-55">{hint}</span>}
    </div>
  )
}
