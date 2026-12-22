/**
 * Display formatting helpers: dates (UTC from the API shown in local time), money with the currency symbol, numbers
 * and today's date. The region settings (number style, date format, currency) are applied once /meta has loaded
 * (setRegionFormat, called by UnitsProvider), so India shows ₹1,23,456.00 and 26-11-2026.
 */
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import utc from 'dayjs/plugin/utc'

dayjs.extend(relativeTime)
dayjs.extend(utc)

const EMPTY = '—'

/** Region formatting in force (defaults until /meta arrives). */
export const regionFormat = { locale: 'en-IN', dateFormat: 'DD-MM-YYYY', currency: '₹', currencyCode: 'INR' }

/** Applies the region settings from /meta. */
export function setRegionFormat(settings: Record<string, string | number | boolean> | undefined) {
  if (!settings) return
  regionFormat.locale = String(settings['region.locale'] || regionFormat.locale)
  regionFormat.dateFormat = String(settings['region.date_format'] || regionFormat.dateFormat)
  regionFormat.currency = String(settings['estimate.currency'] || regionFormat.currency)
  regionFormat.currencyCode = String(settings['region.currency_code'] || regionFormat.currencyCode)
}

/** UTC timestamp -> date + time in local time ("26-11-2026 4:05 PM"). */
export const fmtDateTime = (timestamp?: string | null) =>
  (timestamp ? dayjs.utc(timestamp).local().format(`${regionFormat.dateFormat} h:mm A`) : EMPTY)

/** Date or timestamp -> the region's date format (plain dates are not shifted by the time zone). */
export function fmtDate(value?: string | null): string {
  if (!value) return EMPTY
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? dayjs(value).format(regionFormat.dateFormat) : dayjs.utc(value).local().format(regionFormat.dateFormat)
}

/** UTC timestamp -> relative text such as "3 hours ago". */
export const fromNow = (timestamp?: string | null) => (timestamp ? dayjs.utc(timestamp).local().fromNow() : EMPTY)

/** Money with a currency symbol in the region's grouping: "₹1,23,456.50" / "$123,456.50". */
export function fmtMoney(value?: number | string | null, currency = regionFormat.currency, decimals = 2): string {
  if (value == null || value === '' || Number.isNaN(Number(value))) return EMPTY
  const amount = Number(value)
  const text = Math.abs(amount).toLocaleString(regionFormat.locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
  return `${amount < 0 ? '−' : ''}${currency}${text}`
}

/** Big amounts the way people say them: ₹52.1 L, ₹1.25 Cr (India) or $1.2M. */
export function fmtMoneyShort(value?: number | null, currency = regionFormat.currency): string {
  if (value == null || Number.isNaN(value)) return EMPTY
  const amount = Math.abs(value)
  const sign = value < 0 ? '−' : ''
  if (regionFormat.locale === 'en-IN') {
    if (amount >= 1e7) return `${sign}${currency}${(amount / 1e7).toFixed(2)} Cr`
    if (amount >= 1e5) return `${sign}${currency}${(amount / 1e5).toFixed(2)} L`
  } else {
    if (amount >= 1e6) return `${sign}${currency}${(amount / 1e6).toFixed(2)}M`
    if (amount >= 1e4) return `${sign}${currency}${(amount / 1e3).toFixed(1)}K`
  }
  return fmtMoney(value, currency, 0)
}

/** Whole or decimal number with the region's grouping. */
export const fmtNumber = (value?: number | null, decimals = 0) =>
  (value == null || Number.isNaN(value) ? EMPTY : value.toLocaleString(regionFormat.locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }))

/** Today's date as YYYY-MM-DD. */
export const todayIso = () => dayjs().format('YYYY-MM-DD')

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen',
  'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

/** Words for 0-999. */
function belowThousand(value: number): string {
  const words: string[] = []
  if (value >= 100) { words.push(`${ONES[Math.floor(value / 100)]} Hundred`); value %= 100 }
  if (value >= 20) words.push(TENS[Math.floor(value / 10)] + (value % 10 ? ` ${ONES[value % 10]}` : ''))
  else if (value) words.push(ONES[value])
  return words.join(' ')
}

/** Whole number in the Indian system: 125000 -> "One Lakh Twenty Five Thousand". */
export function indianWords(value: number): string {
  if (value === 0) return 'Zero'
  const parts: string[] = []
  for (const [size, name] of [[10_000_000, 'Crore'], [100_000, 'Lakh'], [1000, 'Thousand']] as const) {
    if (value >= size) {
      const count = Math.floor(value / size)
      parts.push(`${count >= 100 ? indianWords(count) : belowThousand(count)} ${name}`)
      value %= size
    }
  }
  if (value) parts.push(belowThousand(value))
  return parts.join(' ')
}

/** "Rupees One Lakh Twenty Five Thousand and Fifty Paise Only" (same wording as the server's quote text). */
export function rupeesInWords(amount: number): string {
  const rounded = Math.round(Math.abs(amount) * 100) / 100
  const rupees = Math.floor(rounded)
  const paise = Math.round((rounded - rupees) * 100)
  return `Rupees ${indianWords(rupees)}${paise ? ` and ${belowThousand(paise)} Paise` : ''} Only`
}

/** True for a rupee currency symbol. */
export const isRupee = (currency: string) => ['₹', 'Rs', 'Rs.', 'INR'].includes(currency.trim())
