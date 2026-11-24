/**
 * Unit conversion, parsing and formatting. The API is metric (mm, m², m³, kg, t); the UI shows either
 * imperial (feet-inches with fractions, sq ft, cu yd, tons) or metric, chosen per user.
 * "long" lengths are wall/room sizes (ft-in or m); "short" lengths are unit/joint/thickness sizes (in or mm).
 */
export type UnitSystem = 'imperial' | 'metric'
export type LengthScale = 'long' | 'short'

export const MM_PER_INCH = 25.4
export const MM_PER_FOOT = 304.8
export const M2_PER_FT2 = 0.09290304
export const M3_PER_YD3 = 0.764554858
export const M3_PER_FT3 = 0.0283168466
export const T_PER_SHORT_TON = 0.90718474
export const KG_PER_LB = 0.45359237

/** Parses an inch value: "6", "6.5", "3/8", "6 3/8", "6-3/8", with or without a trailing ". */
export function parseInches(text: string): number | null {
  const cleaned = text.replace(/["”]/g, '').trim()
  if (!cleaned) return null
  let match = cleaned.match(/^(\d+(?:\.\d+)?)[\s-]+(\d+)\/(\d+)$/)
  if (match) return Number(match[1]) + Number(match[2]) / Number(match[3])
  match = cleaned.match(/^(\d+)\/(\d+)$/)
  if (match) return Number(match[1]) / Number(match[2])
  const value = Number(cleaned)
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** Parses feet-and-inches: `24' 6"`, `24'6 3/8"`, `8'`, `30"` (inches only) or a decimal number of feet. */
export function parseFeetInches(text: string): number | null {
  const cleaned = text.trim()
  if (!cleaned) return null
  const match = cleaned.match(/^(\d+(?:\.\d+)?)\s*['’]\s*-?\s*(.*)$/)
  if (match) {
    const inches = match[2].trim() ? parseInches(match[2]) : 0
    return inches == null ? null : Number(match[1]) + inches / 12
  }
  if (/["”]\s*$/.test(cleaned)) {
    const inches = parseInches(cleaned)
    return inches == null ? null : inches / 12
  }
  const value = Number(cleaned)
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** Typed text -> millimetres for the given system and scale (null when it cannot be read). */
export function parseLength(text: string, system: UnitSystem, scale: LengthScale): number | null {
  if (system === 'imperial') {
    if (scale === 'long') { const feet = parseFeetInches(text); return feet == null ? null : feet * MM_PER_FOOT }
    const inches = parseInches(text); return inches == null ? null : inches * MM_PER_INCH
  }
  const value = Number(text.trim())
  if (!text.trim() || !Number.isFinite(value) || value < 0) return null
  return scale === 'long' ? value * 1000 : value
}

/** Inches as a whole number plus a reduced fraction ("6 3/8"), rounded to 1/denominator. */
export function fractionText(inches: number, denominator = 8): string {
  let whole = Math.floor(inches + 1e-9)
  let numerator = Math.round((inches - whole) * denominator)
  if (numerator === denominator) { whole += 1; numerator = 0 }
  if (!numerator) return String(whole)
  let reduced = denominator
  while (numerator % 2 === 0 && reduced > 1) { numerator /= 2; reduced /= 2 }
  return `${whole ? `${whole} ` : ''}${numerator}/${reduced}`
}

/** Millimetres -> `12' 6 3/8"` (feet omitted under a foot). */
export function feetInchesText(mm: number, denominator = 8): string {
  const negative = mm < 0
  const totalInches = Math.round((Math.abs(mm) / MM_PER_INCH) * denominator) / denominator
  const feet = Math.floor(totalInches / 12 + 1e-9)
  const inches = totalInches - feet * 12
  return `${negative ? '−' : ''}${feet ? `${feet}' ` : ''}${fractionText(inches, denominator)}"`
}

/** Trims a number to at most `decimals` places without trailing zeros. */
export const trimNumber = (value: number, decimals: number) => String(Number(value.toFixed(decimals)))

/** Millimetres -> the text an input field should hold (no unit suffix for metric). */
export function lengthInputText(mm: number | null | undefined, system: UnitSystem, scale: LengthScale): string {
  if (mm == null || !Number.isFinite(mm)) return ''
  if (system === 'imperial') return scale === 'long' ? feetInchesText(mm) : fractionText(mm / MM_PER_INCH, 16)
  return scale === 'long' ? trimNumber(mm / 1000, 3) : trimNumber(mm, 1)
}

/** Unit label for a length input ("ft", "in", "m", "mm"). */
export const lengthUnitLabel = (system: UnitSystem, scale: LengthScale) =>
  (system === 'imperial' ? (scale === 'long' ? 'ft' : 'in') : (scale === 'long' ? 'm' : 'mm'))

/** Locale number with fixed decimals; "—" for non-numbers. */
export const formatNumber = (value: number | null | undefined, decimals = 0) =>
  (value == null || !Number.isFinite(value) ? '—'
    : value.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }))

/** Millimetres for display with units: `12' 6"` / `3.81 m`, or short scale `3/8"` / `10 mm`. */
export function showLength(mm: number | null | undefined, system: UnitSystem, scale: LengthScale = 'long', fine = false): string {
  if (mm == null || !Number.isFinite(mm)) return '—'
  if (system === 'imperial') return scale === 'long' ? feetInchesText(mm, fine ? 16 : 8) : `${fractionText(mm / MM_PER_INCH, 16)}"`
  return scale === 'long' ? (fine ? `${formatNumber(mm, 0)} mm` : `${formatNumber(mm / 1000, 2)} m`) : `${formatNumber(mm, 0)} mm`
}

/** Square metres for display: "320.5 sq ft" / "29.78 m²". */
export const showArea = (m2: number | null | undefined, system: UnitSystem) =>
  (m2 == null ? '—' : system === 'imperial' ? `${formatNumber(m2 / M2_PER_FT2, 1)} sq ft` : `${formatNumber(m2, 2)} m²`)

/** Cubic metres for display: "2.45 cu yd" / "1.87 m³". */
export const showVolume = (m3: number | null | undefined, system: UnitSystem) =>
  (m3 == null ? '—' : system === 'imperial' ? `${formatNumber(m3 / M3_PER_YD3, 2)} cu yd` : `${formatNumber(m3, 2)} m³`)

/** Cubic metres in cubic feet (imperial) or litres (metric), for small mortar batches. */
export const showSmallVolume = (m3: number | null | undefined, system: UnitSystem) =>
  (m3 == null ? '—' : system === 'imperial' ? `${formatNumber(m3 / M3_PER_FT3, 1)} cu ft` : `${formatNumber(m3 * 1000, 0)} L`)

/** Metric tonnes for display: "3.2 tons" (US short tons) / "2.9 t". */
export const showTonnes = (tonnes: number | null | undefined, system: UnitSystem) =>
  (tonnes == null ? '—' : system === 'imperial' ? `${formatNumber(tonnes / T_PER_SHORT_TON, 2)} tons` : `${formatNumber(tonnes, 2)} t`)

/** Area value in the system's unit (for number inputs). */
export const areaToDisplay = (m2: number, system: UnitSystem) => (system === 'imperial' ? m2 / M2_PER_FT2 : m2)
/** Area typed in the system's unit -> m². */
export const areaFromDisplay = (value: number, system: UnitSystem) => (system === 'imperial' ? value * M2_PER_FT2 : value)
/** Area unit label. */
export const areaUnitLabel = (system: UnitSystem) => (system === 'imperial' ? 'sq ft' : 'm²')
/** Volume unit label for big volumes. */
export const volumeUnitLabel = (system: UnitSystem) => (system === 'imperial' ? 'cu yd' : 'm³')
/** m³ in the big-volume display unit. */
export const volumeToDisplay = (m3: number, system: UnitSystem) => (system === 'imperial' ? m3 / M3_PER_YD3 : m3)

/** Temperature typed in the system's unit -> °C, and back. */
export const temperatureToC = (value: number, system: UnitSystem) => (system === 'imperial' ? ((value - 32) * 5) / 9 : value)
export const temperatureFromC = (celsius: number, system: UnitSystem) => (system === 'imperial' ? (celsius * 9) / 5 + 32 : celsius)
/** Wind typed in mph / km/h -> km/h, and back. */
export const windToKmh = (value: number, system: UnitSystem) => (system === 'imperial' ? value * 1.609344 : value)
export const windFromKmh = (kmh: number, system: UnitSystem) => (system === 'imperial' ? kmh / 1.609344 : kmh)

/** Unit-code labels for estimate lines and the price book. */
export const unitCodeLabels: Record<string, string> = {
  ea: 'each', bag: 'bag', m3: 'm³', yd3: 'cu yd', t: 't', ton: 'ton', m: 'm', ft: 'ft', m2: 'm²', ft2: 'sq ft', day: 'day', hr: 'hr',
}
