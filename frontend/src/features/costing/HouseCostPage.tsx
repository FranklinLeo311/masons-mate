/**
 * House Cost (route /cost): a whole-house budget from the built-up area, the way Tamil Nadu builders quote it.
 * Floors (G, G+1 ...), finish quality (per sq ft rates from Settings > House cost), porch / sit-out, compound wall,
 * sump and septic tank -> total and cost per sq ft, where the money goes (cost split pick list), thumb-rule material
 * quantities priced from the price book, stage-wise payment schedule and the home-loan EMI.
 */
import { InputNumber, Segmented, Select, Slider, Switch } from 'antd'
import { motion } from 'motion/react'
import { useMemo, useState } from 'react'
import { useSetting } from '../../api/hooks'
import type { HouseCostIn, HouseCostOut, Quality } from '../../api/types'
import {
  AnimatedNumber, Figure, FigureRow, LengthInput, PageHeader, ProgressBar, RevealItem, RevealList, SectionCard, useUnits,
} from '../../components/ui'
import { fmtMoney, fmtMoneyShort, regionFormat } from '../../utils/format'
import { areaFromDisplay, areaToDisplay, areaUnitLabel, formatNumber, M2_PER_FT2, unitCodeLabels } from '../../utils/units'
import { CalcNotes, ResultActions, ResultsCard, TakeoffTable } from '../calculators/CalcShared'
import { Field } from '../calculators/Field'
import { useCalc } from '../calculators/useCalc'

/** Finish levels with what each usually includes. */
const qualities: { value: Quality; label: string; blurb: string }[] = [
  { value: 'basic', label: 'Basic', blurb: 'Chamber brick, ceramic tiles, standard fittings, emulsion paint.' },
  { value: 'standard', label: 'Standard', blurb: 'Wire-cut / AAC, 2 × 2 vitrified tiles, branded fittings, putty finish.' },
  { value: 'premium', label: 'Premium', blurb: 'Large-format tiles or granite, teak frames, premium fittings and paint.' },
]
const barColors = ['#a3361f', '#2563a8', '#b7791f', '#2f7d4f', '#6b4fa3', '#0f7c86', '#a0522d', '#4a5568', '#c05621', '#2c7a7b', '#805ad5', '#718096', '#9c4221']

/** House cost estimator page. */
export default function HouseCostPage() {
  const units = useUnits()
  const city = useSetting<string>('region.city', '')
  const rates = {
    basic: Number(useSetting<number>('costing.rate_basic', 2000)),
    standard: Number(useSetting<number>('costing.rate_standard', 2400)),
    premium: Number(useSetting<number>('costing.rate_premium', 3000)),
  }
  const [floorAreaM2, setFloorAreaM2] = useState(1000 * M2_PER_FT2)
  const [floors, setFloors] = useState(2)
  const [porchM2, setPorchM2] = useState(150 * M2_PER_FT2)
  const [quality, setQuality] = useState<Quality>('standard')
  const [customRate, setCustomRate] = useState<number | null>(null)
  const [compoundMm, setCompoundMm] = useState<number | null>(140 * 304.8)
  const [sumpLitres, setSumpLitres] = useState(10000)
  const [septic, setSeptic] = useState(true)
  const [loanAmount, setLoanAmount] = useState(3_000_000)
  const [loanRate, setLoanRate] = useState<number | null>(null)
  const [loanYears, setLoanYears] = useState(20)

  const request = useMemo<HouseCostIn>(() => ({
    floor_area_m2: floorAreaM2, floors, porch_area_m2: porchM2, quality, rate_per_sqft: customRate, compound_wall_mm: compoundMm ?? 0,
    sump_litres: sumpLitres, septic_tank: septic, loan_amount: loanAmount, loan_rate_pct: loanRate, loan_years: loanYears,
  }), [floorAreaM2, floors, porchM2, quality, customRate, compoundMm, sumpLitres, septic, loanAmount, loanRate, loanYears])
  const { data: result, isFetching, error } = useCalc<HouseCostOut>('house-cost', request, floorAreaM2 > 0)

  const areaInput = (value: number, onChange: (m2: number) => void) => (
    <InputNumber className="!w-full" min={0} suffix={areaUnitLabel(units.system)} value={Number(areaToDisplay(value, units.system).toFixed(0))}
                 onChange={(next) => onChange(areaFromDisplay(Number(next ?? 0), units.system))} />
  )

  const inputs = (
    <>
      <SectionCard title="The house">
        <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
          <Field label="Built-up area per floor">{areaInput(floorAreaM2, setFloorAreaM2)}</Field>
          <Field label="Floors">
            <Segmented block value={floors} onChange={(value) => setFloors(Number(value))}
                       options={[1, 2, 3, 4].map((count) => ({ value: count, label: count === 1 ? 'G' : `G+${count - 1}` }))} />
          </Field>
          <Field label="Car porch / sit-out" hint="charged at a reduced rate">{areaInput(porchM2, setPorchM2)}</Field>
          <Field label="Your rate (optional)" hint="leave blank to use the finish rate">
            <InputNumber className="!w-full" min={0} prefix={regionFormat.currency} suffix="/ sq ft" value={customRate} placeholder={String(rates[quality])}
                         onChange={(value) => setCustomRate(value == null ? null : Number(value))} />
          </Field>
        </div>
        <div className="mb-1 text-[13px] font-semibold opacity-70">Finish</div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {qualities.map((entry) => {
            const selected = entry.value === quality
            return (
              <motion.button key={entry.value} type="button" onClick={() => setQuality(entry.value)} aria-pressed={selected} whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }}
                             className={`relative cursor-pointer overflow-hidden rounded-lg border p-3 text-left transition-colors ${selected ? 'border-brick bg-brick/10' : 'border-black/10 bg-transparent'}`}>
                {selected && <motion.span layoutId="quality-pill" className="absolute inset-x-0 top-0 h-1 bg-brick" />}
                <div className="display-title text-xl leading-none">{entry.label}</div>
                <div className="num text-sm font-semibold">{fmtMoney(rates[entry.value], undefined, 0)} / sq ft</div>
                <div className="mt-1 text-xs opacity-65">{entry.blurb}</div>
              </motion.button>
            )
          })}
        </div>
      </SectionCard>
      <SectionCard title="Outside works">
        <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-3">
          <Field label="Compound wall length"><LengthInput value={compoundMm} onChange={setCompoundMm} /></Field>
          <Field label="Sump">
            <Select value={sumpLitres} onChange={setSumpLitres}
                    options={[0, 6000, 8000, 10000, 12000, 15000, 20000].map((litres) => ({ value: litres, label: litres ? `${formatNumber(litres)} litres` : 'None' }))} />
          </Field>
          <Field label="Septic tank"><Switch checked={septic} onChange={setSeptic} /></Field>
        </div>
      </SectionCard>
      <SectionCard title="Home loan (EMI)">
        <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
          <Field label="Loan amount" hint={result ? <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-chalk underline" onClick={() => setLoanAmount(Math.round(result.total * 0.8 / 10000) * 10000)}>Use 80% of the cost</button> : undefined}>
            <InputNumber className="!w-full" min={0} step={100000} prefix={regionFormat.currency} value={loanAmount} onChange={(value) => setLoanAmount(Number(value ?? 0))}
                         formatter={(value) => (value ? Number(value).toLocaleString(regionFormat.locale) : '')} parser={(value) => Number((value ?? '').replace(/[^0-9.]/g, ''))} />
          </Field>
          <Field label="Interest % per year">
            <InputNumber className="!w-full" min={0} max={20} step={0.05} value={loanRate ?? result?.loan.rate_pct} onChange={(value) => setLoanRate(value == null ? null : Number(value))} />
          </Field>
        </div>
        <Field label={`Tenure: ${loanYears} years`}><Slider min={5} max={30} value={loanYears} onChange={setLoanYears} /></Field>
      </SectionCard>
    </>
  )

  const results = result && (
    <ResultsCard title={`Estimate${city ? ` · ${city}` : ''}`} loading={isFetching} error={error}
      actions={<ResultActions tool="house-cost" inputs={request} items={result.estimate_items}
                              suggestedTitle={`House ${formatNumber(result.built_up_sqft)} sq ft, ${floors === 1 ? 'G' : `G+${floors - 1}`}, ${quality}`} />}>
      <div className="rounded-xl bg-gradient-to-br from-brick to-[#6e2414] p-5 text-white shadow-sm">
        <div className="text-[11px] font-bold uppercase tracking-widest opacity-75">Total budget</div>
        <div className="display-title text-5xl leading-tight"><AnimatedNumber value={result.total} format={(value) => fmtMoneyShort(value)} /></div>
        <div className="num text-sm opacity-85">{fmtMoney(result.total, undefined, 0)} · {fmtMoney(result.cost_per_sqft, undefined, 0)} per sq ft · {formatNumber(result.built_up_sqft)} sq ft built-up</div>
      </div>
      <FigureRow>
        <Figure label="Building" value={fmtMoneyShort(result.building_cost)} note={`${fmtMoney(result.rate_per_sqft, undefined, 0)} / sq ft`} />
        <Figure label="Outside works" value={fmtMoneyShort(result.extras.reduce((sum, extra) => sum + extra.amount, 0))} note={`${result.extras.length} items`} accent="chalk" />
        <Figure label="EMI" value={fmtMoney(result.loan.emi, undefined, 0)} note={`${result.loan.years} yrs @ ${result.loan.rate_pct}%`} accent="ok" />
      </FigureRow>

      <div>
        <div className="figure-label mb-2">Where the money goes</div>
        <div className="mb-3 flex h-3 w-full overflow-hidden rounded-full">
          {result.breakdown.map((part, index) => (
            <motion.div key={part.code} title={`${part.label} ${part.pct.toFixed(1)}%`} style={{ background: barColors[index % barColors.length] }}
                        initial={{ width: 0 }} animate={{ width: `${part.pct}%` }} transition={{ duration: 0.8, delay: index * 0.03 }} />
          ))}
        </div>
        <RevealList className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
          {result.breakdown.map((part, index) => (
            <RevealItem key={part.code} className="flex items-center gap-2 text-sm">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: barColors[index % barColors.length] }} />
              <span className="min-w-0 flex-1 truncate">{part.label}</span>
              <span className="num text-xs opacity-60">{part.pct.toFixed(1)}%</span>
              <span className="num w-24 text-right">{fmtMoneyShort(part.amount)}</span>
            </RevealItem>
          ))}
        </RevealList>
      </div>

      <div>
        <div className="figure-label mb-2">Stage-wise payments</div>
        <RevealList className="flex flex-col gap-2">
          {result.stages.map((stage, index) => (
            <RevealItem key={stage.code}>
              <div className="flex items-baseline gap-2 text-sm">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brick text-[11px] font-bold text-white">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate">{stage.label}</span>
                <span className="num text-xs opacity-60">{stage.pct.toFixed(0)}%</span>
                <span className="num w-28 text-right font-semibold">{fmtMoney(stage.amount, undefined, 0)}</span>
              </div>
              <div className="ml-7 mt-1"><ProgressBar percent={stage.cumulative_pct} height={5} delay={index * 0.05} /></div>
            </RevealItem>
          ))}
        </RevealList>
      </div>

      <TakeoffTable rows={[
        { group: 'Materials (thumb rule)' },
        ...result.quantities.map((row) => ({
          label: row.label, value: `${formatNumber(row.quantity)} ${unitCodeLabels[row.unit_code] ?? row.unit_code}`,
          note: row.price_book_cost != null ? fmtMoneyShort(row.price_book_cost) : '',
        })),
        ...(result.extras.length ? [{ group: 'Outside works' }, ...result.extras.map((extra) => ({ label: extra.label, value: fmtMoney(extra.amount, undefined, 0) }))] : []),
        { group: 'Home loan' },
        { label: 'Monthly EMI', value: fmtMoney(result.loan.emi, undefined, 0) },
        { label: 'Total interest', value: fmtMoneyShort(result.loan.interest), note: `total payable ${fmtMoneyShort(result.loan.total_payable)}` },
      ]} />
      <CalcNotes notes={result.notes} />
    </ResultsCard>
  )

  return (
    <div className="page">
      <PageHeader title="House Cost" meta={<span className="text-sm opacity-60">Budget a new house by built-up area</span>} />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <div className="flex min-w-0 flex-col gap-4">{inputs}</div>
        <div className="min-w-0 xl:sticky xl:top-2">{results}</div>
      </div>
    </div>
  )
}
