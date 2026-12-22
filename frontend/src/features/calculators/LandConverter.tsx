/**
 * Land & Units: converts plot areas between the units used in Tamil Nadu and elsewhere (sq ft, cent, ground, acre,
 * hectare, sq m, sq yard / gaj, square) and gives quick site conversions (bags, units of sand, metres <-> feet).
 * Pure arithmetic on definitions, so it runs in the browser.
 */
import { InputNumber, Select } from 'antd'
import { motion } from 'motion/react'
import { useState } from 'react'
import { SectionCard } from '../../components/ui'
import { formatNumber } from '../../utils/units'
import { CalcSheet, TakeoffTable } from './CalcShared'
import { Field } from './Field'

/** Land units in square feet. */
const landUnits = [
  { code: 'sqft', label: 'Square feet', sqft: 1 },
  { code: 'cent', label: 'Cent', sqft: 435.6, note: 'Tamil Nadu / Kerala: 1/100 acre' },
  { code: 'ground', label: 'Ground (Chennai)', sqft: 2400, note: '1 ground = 2,400 sq ft' },
  { code: 'acre', label: 'Acre', sqft: 43560 },
  { code: 'hectare', label: 'Hectare', sqft: 107639.104 },
  { code: 'sqm', label: 'Square metre', sqft: 10.7639104 },
  { code: 'sqyd', label: 'Square yard (gaj)', sqft: 9 },
  { code: 'square', label: 'Square (builders)', sqft: 100, note: '1 square = 100 sq ft of built-up area' },
]

/** Quick site conversions. */
const siteFacts = [
  { label: '1 bag of cement', value: '50 kg = 0.0347 m³ = 1.23 cft' },
  { label: '1 unit of sand / jelly', value: '100 cft = 2.83 m³ (one lorry load)' },
  { label: '1 m³', value: '35.31 cft' },
  { label: '1 brass', value: '100 cft (used in Maharashtra)' },
  { label: '1 m', value: '3.281 ft = 3 ft 3⅜ in' },
  { label: '9 in brick wall', value: '230 mm · 4½ in = 115 mm' },
  { label: 'TMT weight', value: 'd² / 162 kg per metre (12 mm = 0.889 kg/m)' },
  { label: '1 tonne of steel', value: '1,000 kg ≈ 94 bars of 12 mm × 12 m' },
]

/** Land-area converter and site facts. */
export default function LandConverter() {
  const [amount, setAmount] = useState(2.5)
  const [from, setFrom] = useState('ground')
  const source = landUnits.find((unit) => unit.code === from) ?? landUnits[0]
  const sqft = amount * source.sqft

  const inputs = (
    <SectionCard title="Land area">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-3">
        <Field label="Amount"><InputNumber className="!w-full" min={0} value={amount} onChange={(value) => setAmount(Number(value ?? 0))} /></Field>
        <Field label="Unit"><Select value={from} onChange={setFrom} options={landUnits.map((unit) => ({ value: unit.code, label: unit.label }))} /></Field>
      </div>
      {source.note && <div className="text-xs opacity-60">{source.note}</div>}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {landUnits.filter((unit) => unit.code !== from).map((unit, index) => (
          <motion.div key={unit.code} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.03 }}
                      className="rounded-md border border-black/10 p-2">
            <div className="figure-label">{unit.label}</div>
            <motion.div key={`${unit.code}-${sqft}`} initial={{ opacity: 0.4 }} animate={{ opacity: 1 }} className="num text-lg font-semibold">
              {formatNumber(sqft / unit.sqft, sqft / unit.sqft < 10 ? 3 : 1)}
            </motion.div>
          </motion.div>
        ))}
      </div>
    </SectionCard>
  )
  const results = (
    <SectionCard title="Site conversions">
      <TakeoffTable rows={siteFacts.map((fact) => ({ label: fact.label, value: fact.value }))} />
    </SectionCard>
  )
  return <CalcSheet inputs={inputs} results={results} />
}
