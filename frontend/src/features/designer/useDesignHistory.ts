/**
 * Undo / redo history of the design being edited. Every committed change is a snapshot; drags update the design
 * without a snapshot ("preview") and commit once on release; repeated edits of the same field (typing in the
 * properties panel) are merged into one undo step.
 */
import { useCallback, useRef, useState } from 'react'
import type { Design } from '../../api/types'

const MAX_STEPS = 100
/** Edits with the same merge key within this window become one undo step. */
const MERGE_WINDOW_MS = 1200

interface HistoryState { past: Design[]; present: Design; future: Design[] }

/** Design state with undo/redo. */
export function useDesignHistory(initial: Design) {
  const [state, setState] = useState<HistoryState>({ past: [], present: initial, future: [] })
  const lastMerge = useRef<{ key: string; at: number } | null>(null)
  const dragStart = useRef<Design | null>(null)

  /** Applies a change as a new undo step (or merged into the previous one when `mergeKey` repeats quickly). */
  const commit = useCallback((change: (design: Design) => Design, mergeKey?: string) => {
    setState((current) => {
      const next = change(current.present)
      if (next === current.present) return current
      const now = Date.now()
      const merge = mergeKey && lastMerge.current?.key === mergeKey && now - lastMerge.current.at < MERGE_WINDOW_MS
      lastMerge.current = mergeKey ? { key: mergeKey, at: now } : null
      return { past: merge ? current.past : [...current.past, current.present].slice(-MAX_STEPS), present: next, future: [] }
    })
  }, [])

  /** Updates the design during a drag without adding an undo step (the first call remembers where the drag began). */
  const preview = useCallback((change: (design: Design) => Design) => {
    setState((current) => {
      if (!dragStart.current) dragStart.current = current.present
      return { ...current, present: change(current.present) }
    })
  }, [])

  /** Ends a drag: one undo step back to where the drag began (none if nothing moved). */
  const finishPreview = useCallback(() => {
    const started = dragStart.current
    dragStart.current = null
    lastMerge.current = null
    if (!started) return
    setState((current) => (current.present === started ? current : { past: [...current.past, started].slice(-MAX_STEPS), present: current.present, future: [] }))
  }, [])

  /** Steps back one change. */
  const undo = useCallback(() => setState((current) => (current.past.length
    ? { past: current.past.slice(0, -1), present: current.past[current.past.length - 1], future: [current.present, ...current.future] } : current)), [])

  /** Steps forward one undone change. */
  const redo = useCallback(() => setState((current) => (current.future.length
    ? { past: [...current.past, current.present], present: current.future[0], future: current.future.slice(1) } : current)), [])

  /** Replaces everything (design loaded from the server). */
  const reset = useCallback((design: Design) => { setState({ past: [], present: design, future: [] }); lastMerge.current = null }, [])

  return { design: state.present, commit, preview, finishPreview, undo, redo, reset, canUndo: state.past.length > 0, canRedo: state.future.length > 0 }
}
