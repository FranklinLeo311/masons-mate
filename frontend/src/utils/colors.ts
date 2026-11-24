/**
 * Colour palette shared by the Ant Design theme, Tailwind (index.css @theme) and the 3D / plan drawings.
 */
export const palette = {
  primary: '#a3361f',     // brick oxide
  chalk: '#2563a8',       // chalk-line blue: dimensions, selection
  mortar: '#d8d4cc',
  charcoal: '#1e2321',    // side menu
  ok: '#2f7d4f',
  warn: '#a86a00',
  bad: '#b3261e',
} as const

/** Ant Design tag colour for a weather / check level. */
export const levelColor: Record<string, string> = { ok: 'green', warn: 'gold', bad: 'red' }
