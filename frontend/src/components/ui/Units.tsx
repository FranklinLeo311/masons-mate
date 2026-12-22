/**
 * Unit-system building blocks: the provider holding the user's feet / metres choice plus the region's unit profile
 * (cft, kg, °C... from Settings > Region & units), the header toggle, and LengthInput, a text box that accepts
 * feet-inches (24' 6", 3/8) or metric and hands millimetres to the form. The provider also applies the region's
 * money / date / number formats once /meta has loaded.
 */
import { Input, Segmented, type InputProps } from 'antd'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useMeta } from '../../api/hooks'
import { useAuth } from '../../auth/AuthContext'
import { setRegionFormat } from '../../utils/format'
import { readStored, writeStored } from '../../utils/storage'
import {
  effectiveProfile, indiaProfile, lengthInputText, lengthUnitLabel, parseLength, showArea, showBulk, showKg, showLength, showTonnes,
  showVolume, type LengthScale, type UnitProfile, type UnitSystem,
} from '../../utils/units'

const STORAGE_KEY = 'mm.units'

interface UnitsState {
  system: UnitSystem
  setSystem: (system: UnitSystem) => void
  /** Region unit profile in force (metres mode = fully metric). */
  profile: UnitProfile
  /** System used for small sizes (bricks, joints, thickness): inches or mm. */
  shortSystem: UnitSystem
  /** Length with units in the current system. */
  length: (mm: number | null | undefined, scale?: LengthScale, fine?: boolean) => string
  area: (m2: number | null | undefined) => string
  volume: (m3: number | null | undefined) => string
  /** Sand / aggregate volume with the lorry measure (units / brass). */
  bulk: (m3: number | null | undefined) => string
  tonnes: (tonnes: number | null | undefined) => string
  kg: (kg: number | null | undefined) => string
  fahrenheit: boolean
}

const UnitsContext = createContext<UnitsState | null>(null)

/** Reads the region's unit profile from the settings. */
function profileFrom(settings: Record<string, string | number | boolean> | undefined): UnitProfile {
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
    const value = String(settings?.[key] ?? '') as T
    return allowed.includes(value) ? value : fallback
  }
  return {
    short: pick('units.short_length', ['in', 'mm'] as const, indiaProfile.short),
    volume: pick('units.volume', ['cft', 'yd3', 'm3'] as const, indiaProfile.volume),
    mass: pick('units.mass', ['kg', 'lb'] as const, indiaProfile.mass),
    temperature: pick('units.temperature', ['C', 'F'] as const, indiaProfile.temperature),
    bulkLot: pick('units.bulk_lot', ['unit', 'brass', 'none'] as const, indiaProfile.bulkLot),
  }
}

/** Provides the unit system: the user's stored choice, else the display.default_units setting. */
export function UnitsProvider({ children }: { children: ReactNode }) {
  const stored = readStored(STORAGE_KEY) as UnitSystem | null
  const [system, setSystemState] = useState<UnitSystem>(stored === 'metric' || stored === 'imperial' ? stored : 'imperial')
  const { user } = useAuth()
  const { data: meta } = useMeta(!!user)

  // Without a stored choice, follow the business default once /meta has loaded.
  useEffect(() => {
    const fallback = meta?.settings['display.default_units']
    if (!stored && (fallback === 'metric' || fallback === 'imperial')) setSystemState(fallback)
  }, [meta, stored])

  // Region money / number / date formats follow the settings.
  setRegionFormat(meta?.settings)

  // Stores the user's choice.
  const setSystem = useCallback((next: UnitSystem) => { setSystemState(next); writeStored(STORAGE_KEY, next) }, [])

  const value = useMemo<UnitsState>(() => {
    const regionProfile = profileFrom(meta?.settings)
    const profile = effectiveProfile(system, regionProfile)
    const shortSystem: UnitSystem = system === 'imperial' && profile.short === 'in' ? 'imperial' : 'metric'
    return {
      system, setSystem, profile, shortSystem,
      length: (mm, scale = 'long', fine = false) => showLength(mm, scale === 'short' ? shortSystem : system, scale, fine),
      area: (m2) => showArea(m2, system),
      volume: (m3) => showVolume(m3, system, profile),
      bulk: (m3) => showBulk(m3, system, profile),
      tonnes: (tonnes) => showTonnes(tonnes, system, profile),
      kg: (kg) => showKg(kg, system, profile),
      fahrenheit: profile.temperature === 'F',
    }
  }, [system, setSystem, meta])
  return <UnitsContext.Provider value={value}>{children}</UnitsContext.Provider>
}

/** Reads the unit system and its bound formatters; must be used inside UnitsProvider. */
// eslint-disable-next-line react/only-export-components
export function useUnits() {
  const context = useContext(UnitsContext)
  if (!context) throw new Error('useUnits outside UnitsProvider')
  return context
}

/** Feet / Metres switch for the header. */
export function UnitSystemToggle({ size = 'small' }: { size?: 'small' | 'middle' }) {
  const { system, setSystem } = useUnits()
  return <Segmented size={size} value={system} onChange={(value) => setSystem(value as UnitSystem)}
                    options={[{ label: 'Feet', value: 'imperial' }, { label: 'Metres', value: 'metric' }]} />
}

interface LengthInputProps extends Omit<InputProps, 'value' | 'onChange'> {
  /** Value in millimetres (null = empty). */
  value?: number | null
  /** Called with millimetres, or null when the box is empty or unreadable. */
  onChange?: (mm: number | null) => void
  /** 'long' = ft-in / m (walls, rooms); 'short' = in / mm (units, joints, thickness). */
  scale?: LengthScale
}

/** Length text box in the user's unit system; works inside an Ant Design Form.Item (value/onChange in mm). */
export function LengthInput({ value, onChange, scale = 'long', ...props }: LengthInputProps) {
  const units = useUnits()
  const system = scale === 'short' ? units.shortSystem : units.system
  const [text, setText] = useState(() => lengthInputText(value, system, scale))
  const [invalid, setInvalid] = useState(false)

  // Re-format when the value changes from outside (preset picked, unit system switched) and differs from what was typed.
  useEffect(() => {
    const typed = parseLength(text, system, scale)
    if (value == null ? text !== '' && typed != null : typed == null || Math.abs(typed - value) > 0.05) {
      setText(lengthInputText(value, system, scale)); setInvalid(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  // Unit system switched: show the same length in the new units.
  useEffect(() => { setText(lengthInputText(value, system, scale)); setInvalid(false) // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [system])

  /** Keeps the typed text and reports the parsed millimetres. */
  const onTextChange = (next: string) => {
    setText(next)
    const parsed = parseLength(next, system, scale)
    setInvalid(next.trim() !== '' && parsed == null)
    onChange?.(parsed)
  }

  return (
    <Input inputMode="decimal" className="num" status={invalid ? 'error' : undefined} value={text}
           suffix={<span className="text-xs opacity-60">{lengthUnitLabel(system, scale)}</span>}
           placeholder={system === 'imperial' ? (scale === 'long' ? `e.g. 24' 6"` : 'e.g. 4 1/2') : undefined}
           onChange={(event) => onTextChange(event.target.value)}
           onBlur={() => { if (value != null && !invalid) setText(lengthInputText(value, system, scale)) }}
           {...props} />
  )
}
