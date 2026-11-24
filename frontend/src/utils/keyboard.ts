/**
 * Keyboard helpers for pages with single-key shortcuts.
 */

/** Input types that take typed text (radio buttons, checkboxes, sliders... do not). */
const TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'number', 'email', 'password', 'tel', 'url', 'date', 'datetime-local', 'time', 'month', 'week'])

/**
 * True when a key event is aimed at a field the user is typing into, so shortcuts must not fire.
 * Focus on a radio / checkbox (e.g. after clicking an Ant Design Segmented control) does not count — treating every
 * <input> as typing made all shortcuts stop working after a toolbar click.
 */
export function isTextEntryTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element) return false
  if (element.isContentEditable || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT') return true
  if (element.tagName !== 'INPUT') return false
  return TEXT_INPUT_TYPES.has(((element as HTMLInputElement).getAttribute('type') ?? '').toLowerCase())
}
