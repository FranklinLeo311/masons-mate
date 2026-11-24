/**
 * Debounce hook: returns `value` only after it has stopped changing for `delayMs` (used so calculators
 * and search boxes call the API once typing pauses, not on every keystroke).
 */
import { useEffect, useState } from 'react'

/** The latest value, delayed until it has been stable for `delayMs`. */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(timer)
  }, [value, delayMs])
  return debounced
}
