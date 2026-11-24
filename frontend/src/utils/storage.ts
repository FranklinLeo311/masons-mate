/**
 * localStorage helpers that never throw (private mode / blocked storage fall back to defaults).
 */

/** Reads a stored string, or null when missing or unavailable. */
export function readStored(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

/** Stores a string; failures are ignored. */
export function writeStored(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* storage unavailable */ }
}

/** Reads and parses a stored JSON value, or undefined when missing or invalid. */
export function readStoredJson<T>(key: string): T | undefined {
  try { return JSON.parse(readStored(key) ?? 'null') ?? undefined } catch { return undefined }
}

/** Stores a value as JSON; failures are ignored. */
export const writeStoredJson = (key: string, value: unknown) => writeStored(key, JSON.stringify(value))
