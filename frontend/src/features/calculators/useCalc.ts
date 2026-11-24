/**
 * Calculator data hook: posts the inputs to /calc/<tool> once typing pauses and keeps the previous result on screen
 * while the next one loads, so the figures never blank out mid-edit.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { postData } from '../../api/client'
import { appConfig } from '../../config/app'
import { useDebouncedValue } from '../../utils/useDebouncedValue'

/** Runs POST `/calc/${path}` with the debounced `body`; skipped while `enabled` is false (missing inputs). */
export function useCalc<TOut>(path: string, body: object, enabled = true) {
  const debouncedBody = useDebouncedValue(body, appConfig.calcDebounceMs)
  return useQuery({
    queryKey: ['calc', path, debouncedBody],
    queryFn: () => postData<TOut>(`/calc/${path}`, debouncedBody),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
  })
}
