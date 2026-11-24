/**
 * Unit-system building blocks: the provider holding the user's imperial/metric choice, the header toggle,
 * and LengthInput, a text box that accepts feet-inches (24' 6", 3/8) or metric and hands millimetres to the form.
 */
import { Input, Segmented, type InputProps } from 'antd'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useMeta } from '../../api/hooks'
import { useAuth } from '../../auth/AuthContext'
import { readStored, writeStored } from '../../utils/storage'
import {
  lengthInputText, lengthUnitLabel, parseLength, showArea, showLength, showTonnes, showVolume,
  type LengthScale, type UnitSystem,
} from '../../utils/units'

const STORAGE_KEY = 'mm.units'

interface UnitsState {
  system: UnitSystem
  setSystem: (system: UnitSystem) => void
  /** Length with units in the current system. */
  length: (mm: number | null | undefined, scale?: LengthScale, fine?: boolean) => string
  area: (m2: number | null | undefined) => string
  volume: (m3: number | null | undefined) => string
  tonnes: (tonnes: number | null | undefined) => string
}

const UnitsContext = createContext<UnitsState | null>(null)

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

  // Stores the user's choice.
  const setSystem = useCallback((next: UnitSystem) => { setSystemState(next); writeStored(STORAGE_KEY, next) }, [])

  const value = useMemo<UnitsState>(() => ({
    system, setSystem,
    length: (mm, scale = 'long', fine = false) => showLength(mm, system, scale, fine),
    area: (m2) => showArea(m2, system),
    volume: (m3) => showVolume(m3, system),
    tonnes: (tonnes) => showTonnes(tonnes, system),
  }), [system, setSystem])
  return <UnitsContext.Provider value={value}>{children}</UnitsContext.Provider>
}

/** Reads the unit system and its bound formatters; must be used inside UnitsProvider. */
// eslint-disable-next-line react/only-export-components
export function useUnits() {
  const context = useContext(UnitsContext)
  if (!context) throw new Error('useUnits outside UnitsProvider')
  return context
}

/** Imperial / Metric switch for the header. */
export function UnitSystemToggle({ size = 'small' }: { size?: 'small' | 'middle' }) {
  const { system, setSystem } = useUnits()
  return <Segmented size={size} value={system} onChange={(value) => setSystem(value as UnitSystem)}
                    options={[{ label: 'Imperial', value: 'imperial' }, { label: 'Metric', value: 'metric' }]} />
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
  const { system } = useUnits()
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
           placeholder={system === 'imperial' ? (scale === 'long' ? `e.g. 24' 6"` : 'e.g. 3/8') : undefined}
           onChange={(event) => onTextChange(event.target.value)}
           onBlur={() => { if (value != null && !invalid) setText(lengthInputText(value, system, scale)) }}
           {...props} />
  )
}
