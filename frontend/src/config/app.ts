/**
 * Front-end configuration and the permission codes used by the UI.
 * Business configuration (settings, pick lists, bricks and blocks, price book) comes from GET /api/meta.
 */
export const appConfig = {
  name: "Mason's Mate",
  tagline: 'Take-offs · designs · quotes',
  apiBase: import.meta.env.VITE_API_BASE ?? '/api',
  pageSizes: [20, 50, 100],
  defaultPageSize: 20,
  /** delay before a calculator re-runs on the server after typing */
  calcDebounceMs: 250,
  /** localStorage keys */
  storage: { theme: 'mm.theme', nav: 'mm.nav' },
} as const

export type Permission =
  | 'projects:read' | 'projects:write' | 'estimates:write' | 'designs:write' | 'catalog:write' | 'settings:write' | 'users:write'

/** Roles an admin can give a user (Settings > Users). */
export const roleOptions = ['admin', 'estimator', 'viewer'] as const

/** Calculator tabs (route /tools/:tool). */
export const calculatorTools = [
  { key: 'wall', label: 'Brick & Block' },
  { key: 'concrete', label: 'Concrete & RCC' },
  { key: 'plaster', label: 'Plaster' },
  { key: 'tiles', label: 'Tiles & Flooring' },
  { key: 'paint', label: 'Paint' },
  { key: 'steel', label: 'Steel (TMT)' },
  { key: 'mortar', label: 'Mortar & Weather' },
  { key: 'pavers', label: 'Pavers' },
  { key: 'coursing', label: 'Coursing' },
  { key: 'land', label: 'Land & Units' },
] as const
