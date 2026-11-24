/**
 * Display formatting helpers: dates (UTC from the API shown in local time), money with the estimate's currency
 * symbol, numbers and today's date.
 */
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import utc from 'dayjs/plugin/utc'

dayjs.extend(relativeTime)
dayjs.extend(utc)

const EMPTY = '—'

/** UTC timestamp -> "MM/DD/YYYY h:mm A" in local time. */
export const fmtDateTime = (timestamp?: string | null) => (timestamp ? dayjs.utc(timestamp).local().format('MM/DD/YYYY h:mm A') : EMPTY)

/** Date or timestamp -> "MM/DD/YYYY" (plain dates are not shifted by the time zone). */
export function fmtDate(value?: string | null): string {
  if (!value) return EMPTY
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? dayjs(value).format('MM/DD/YYYY') : dayjs.utc(value).local().format('MM/DD/YYYY')
}

/** UTC timestamp -> relative text such as "3 hours ago". */
export const fromNow = (timestamp?: string | null) => (timestamp ? dayjs.utc(timestamp).local().fromNow() : EMPTY)

/** Money with a currency symbol: "$1,234.50". */
export function fmtMoney(value?: number | string | null, currency = '$'): string {
  if (value == null || value === '' || Number.isNaN(Number(value))) return EMPTY
  return `${currency}${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** Whole or decimal number with grouping. */
export const fmtNumber = (value?: number | null, decimals = 0) =>
  (value == null || Number.isNaN(value) ? EMPTY : value.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }))

/** Today's date as YYYY-MM-DD. */
export const todayIso = () => dayjs().format('YYYY-MM-DD')
