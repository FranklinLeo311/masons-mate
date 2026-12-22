/**
 * Printable client quote: company block, client and job, line items, totals and notes. The print stylesheet hides
 * everything else on the page, so the browser's Print (or Save as PDF) outputs just the quote.
 */
import type { EstimateDetail, EstimateLine } from '../../api/types'
import { fmtDate, fmtMoney, isRupee, regionFormat, rupeesInWords } from '../../utils/format'
import { unitCodeLabels } from '../../utils/units'

/** Print rules: only #quote-print is visible, laid out on a plain white page. */
const printCss = `
@media print {
  body * { visibility: hidden !important; }
  #quote-print, #quote-print * { visibility: visible !important; }
  #quote-print { position: absolute; left: 0; top: 0; width: 100%; padding: 0 !important; color: #000; background: #fff; }
  .ant-modal-mask { display: none !important; }
  @page { margin: 16mm; }
}`

interface QuotePrintProps {
  estimate: EstimateDetail
  lines: EstimateLine[]
  totals: { subtotal: number; markup: number; tax: number; total: number }
}

/** The quote document as the client will see it. */
export default function QuotePrint({ estimate, lines, totals }: QuotePrintProps) {
  const money = (value: number) => fmtMoney(value, estimate.currency)
  const company = estimate.company
  return (
    <div id="quote-print" className="bg-white p-6 text-[13px] text-black">
      <style>{printCss}</style>
      <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-black pb-3">
        <div>
          <div className="display-title text-3xl leading-none">{company.name}</div>
          <div className="mt-1 whitespace-pre-line text-xs">{[company.address, company.phone, company.email].filter(Boolean).join('\n')}</div>
          {company.gstin && <div className="mt-1 text-xs font-semibold">GSTIN: {company.gstin}</div>}
        </div>
        <div className="text-right">
          <div className="display-title text-2xl leading-none">Estimate</div>
          <div className="num">{estimate.estimate_number}</div>
          <div className="text-xs">Date {fmtDate(estimate.estimate_date)}{estimate.valid_until ? ` · valid until ${fmtDate(estimate.valid_until)}` : ''}</div>
        </div>
      </div>
      <div className="my-4 grid grid-cols-2 gap-4">
        <div><div className="text-[11px] font-bold uppercase tracking-wider">Prepared for</div><div className="font-semibold">{estimate.client_name || '—'}</div></div>
        <div><div className="text-[11px] font-bold uppercase tracking-wider">Job</div><div className="font-semibold">{estimate.title}</div>{estimate.project_name && <div className="text-xs">{estimate.project_name}</div>}</div>
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-black text-left text-[11px] uppercase tracking-wider">
            <th className="py-1.5">Description</th><th className="py-1.5 text-right">Qty</th><th className="py-1.5 pl-2">Unit</th>
            <th className="py-1.5 text-right">Unit price</th><th className="py-1.5 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => (
            <tr key={index} className="border-b border-black/20">
              <td className="py-1.5 pr-2">{line.description}</td>
              <td className="num py-1.5 text-right">{Number(line.quantity).toLocaleString(regionFormat.locale)}</td>
              <td className="py-1.5 pl-2">{unitCodeLabels[line.unit_code] ?? line.unit_code}</td>
              <td className="num py-1.5 text-right">{money(Number(line.unit_price))}</td>
              <td className="num py-1.5 text-right">{money(Number(line.quantity) * Number(line.unit_price))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ml-auto mt-3 flex w-72 flex-col gap-1">
        <div className="flex justify-between"><span>Materials &amp; labour</span><span className="num">{money(totals.subtotal)}</span></div>
        {totals.markup > 0 && <div className="flex justify-between"><span>Overhead &amp; profit</span><span className="num">{money(totals.markup)}</span></div>}
        {totals.tax > 0 && <div className="flex justify-between"><span>{estimate.tax_label ?? 'Tax'} ({estimate.tax_pct}%)</span><span className="num">{money(totals.tax)}</span></div>}
        <div className="display-title flex justify-between border-t-2 border-black pt-1 text-2xl"><span>Total</span><span>{money(totals.total)}</span></div>
      </div>
      {isRupee(estimate.currency) && <div className="mt-2 text-right text-xs italic">{rupeesInWords(totals.total)}</div>}
      {estimate.notes && <div className="mt-6 whitespace-pre-line border-t border-black/30 pt-3 text-xs">{estimate.notes}</div>}
    </div>
  )
}
