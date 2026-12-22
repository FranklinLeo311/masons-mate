/**
 * Mortar & Weather: mix proportions scaled to a batch, plus laying advice for today's temperature and wind.
 * Indian practice: cement : sand mixes (1:3 ... 1:6) measured in cft boxes, buckets or cement bags; hot-weather, monsoon
 * and curing advice. US practice: ASTM C270 types M/S/N/O with lime, in 5-gallon buckets, and TMS 602 cold / hot rules.
 */
import { InputNumber, Select, Switch } from 'antd'
import { motion } from 'motion/react'
import { useMemo, useState } from 'react'
import { mortarLabel, useMortarTypes, usePractice } from '../../api/hooks'
import type { MortarCalcOut, WeatherOut } from '../../api/types'
import { LevelTag, SectionCard, useUnits } from '../../components/ui'
import {
  formatNumber, fractionText, M3_PER_FT3, showSmallVolume, temperatureFromC, temperatureToC, windFromKmh, windToKmh,
} from '../../utils/units'
import { CalcNotes, CalcSheet, FieldGrid, FieldGroupTitle, ResultActions, ResultsCard, TakeoffTable } from './CalcShared'
import { Field } from './Field'
import { useCalc } from './useCalc'

/** Measuring vessels with their volume in m³. */
const measures = {
  india: [{ value: 'box', label: '1 cft measuring box', m3: M3_PER_FT3 }, { value: 'bag', label: 'Cement-bag volumes (1.23 cft)', m3: 0.0347 },
          { value: 'bucket', label: '20-litre buckets', m3: 0.02 }],
  us: [{ value: 'bucket5gal', label: '5-gallon buckets', m3: 0.018927 }, { value: 'cuft', label: 'Cubic feet', m3: M3_PER_FT3 },
       { value: 'shovel', label: 'Shovels (approx.)', m3: 0.00425 }],
} as const

/** Mortar mix and laying-weather tab. */
export default function MortarCalculator({ initialInputs }: { initialInputs?: { mortar_type?: string; batch_m3?: number; temp_c?: number; wind_kmh?: number; rain?: boolean } }) {
  const units = useUnits()
  const practice = usePractice()
  const india = practice === 'india'
  const mortarTypes = useMortarTypes()
  const [mortarTypeState, setMortarType] = useState<string | undefined>(initialInputs?.mortar_type)
  const mortarType = mortarTypeState ?? (mortarTypes.find((mortar) => mortar.code === (india ? '1:6' : 'N')) ?? mortarTypes[0])?.code ?? '1:6'
  const [batchM3, setBatchM3] = useState(initialInputs?.batch_m3 ?? (india ? 10 * M3_PER_FT3 : 6 * M3_PER_FT3))
  const [measureCode, setMeasureCode] = useState<string>()
  const [tempC, setTempC] = useState(initialInputs?.temp_c ?? (india ? 34 : 2))
  const [windKmh, setWindKmh] = useState(initialInputs?.wind_kmh ?? (india ? 12 : 16))
  const [rain, setRain] = useState(initialInputs?.rain ?? false)
  const options = measures[india ? 'india' : 'us']
  const measure = options.find((option) => option.value === measureCode) ?? options[0]
  const mph = units.system === 'imperial' && !india
  const smallBatchInCft = units.system === 'imperial'

  const mortarRequest = useMemo(() => ({ mortar_type: mortarType, batch_m3: batchM3 }), [mortarType, batchM3])
  const weatherRequest = useMemo(() => ({ temp_c: tempC, wind_kmh: windKmh, rain }), [tempC, windKmh, rain])
  const { data: mix, isFetching, error } = useCalc<MortarCalcOut>('mortar', mortarRequest, batchM3 > 0)
  const { data: weather } = useCalc<WeatherOut>('weather', weatherRequest)
  const selected = mortarTypes.find((mortar) => mortar.code === mortarType)

  /** One recipe tile: amount in the chosen measure, plus bags. */
  const part = (label: string, m3: number, bags?: number, bagLabel?: string) => (
    <motion.div layout className="rounded-md bg-black/[.04] p-3">
      <div className="figure-label">{label}</div>
      <div className="figure">{fractionText(m3 / measure.m3, 4)}</div>
      <div className="num text-xs opacity-60">{measure.label.toLowerCase()}{bags != null ? ` · ${formatNumber(bags, 2)} ${bagLabel}` : ''}</div>
    </motion.div>
  )

  const inputs = (
    <>
      <SectionCard title="Mortar mix">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {mortarTypes.map((mortar) => (
            <motion.button key={mortar.code} type="button" onClick={() => setMortarType(mortar.code)} aria-pressed={mortar.code === mortarType} whileTap={{ scale: 0.95 }}
                           className={`cursor-pointer rounded-md border p-2 text-left transition-colors ${mortar.code === mortarType ? 'border-brick bg-brick/10' : 'border-black/10 bg-transparent hover:border-brick/50'}`}>
              <div className="display-title text-3xl leading-none">{mortar.code}</div>
              <div className="num text-xs opacity-60">{Number(mortar.lime_parts) ? `1 : ${fractionText(mortar.lime_parts, 4)} : ${fractionText(mortar.sand_parts, 4)}` : 'cement : sand'}</div>
            </motion.button>
          ))}
        </div>
        {selected && (
          <p className="mb-0 mt-3">
            <LevelTag level="ok">{india || units.system === 'metric' ? `${formatNumber(selected.strength_mpa, 1)} MPa` : `${formatNumber(selected.strength_psi)} psi`} min. 28-day</LevelTag>{' '}
            {selected.use_text}
          </p>
        )}
        <FieldGroupTitle>Batch</FieldGroupTitle>
        <FieldGrid>
          <Field label={`Batch of mortar (${smallBatchInCft ? 'cft' : 'litres'})`}>
            <InputNumber className="!w-full" min={0} value={Number((smallBatchInCft ? batchM3 / M3_PER_FT3 : batchM3 * 1000).toFixed(2))}
                         onChange={(value) => setBatchM3(smallBatchInCft ? Number(value ?? 0) * M3_PER_FT3 : Number(value ?? 0) / 1000)} />
          </Field>
          <Field label="Measure with">
            <Select value={measure.value} onChange={setMeasureCode} options={options.map(({ value, label }) => ({ value, label }))} />
          </Field>
        </FieldGrid>
      </SectionCard>
      <SectionCard title="Laying weather">
        <FieldGrid>
          <Field label={`Air temperature (${units.fahrenheit ? '°F' : '°C'})`}>
            <InputNumber className="!w-full" value={Math.round(temperatureFromC(tempC, units.fahrenheit))} onChange={(value) => setTempC(temperatureToC(Number(value ?? 0), units.fahrenheit))} />
          </Field>
          <Field label={`Wind (${mph ? 'mph' : 'km/h'})`}>
            <InputNumber className="!w-full" min={0} value={Math.round(windFromKmh(windKmh, mph))} onChange={(value) => setWindKmh(windToKmh(Number(value ?? 0), mph))} />
          </Field>
          {india && <Field label="Raining / monsoon"><Switch checked={rain} onChange={setRain} /></Field>}
        </FieldGrid>
        {weather && (
          <motion.div key={weather.title} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2"><LevelTag level={weather.level}>{Math.round(temperatureFromC(tempC, units.fahrenheit))}{units.fahrenheit ? '°F' : '°C'}</LevelTag><strong>{weather.title}</strong></div>
            {weather.during.length > 0 && <><FieldGroupTitle>While laying</FieldGroupTitle>
              <ul className="m-0 flex flex-col gap-1 pl-5">{weather.during.map((line) => <li key={line}>{line}</li>)}</ul></>}
            <FieldGroupTitle>Protecting &amp; curing new work</FieldGroupTitle>
            <ul className="m-0 flex flex-col gap-1 pl-5">{weather.after.map((line) => <li key={line}>{line}</li>)}</ul>
            <div className="text-xs opacity-60">{india ? 'Based on IS 456 curing and common Tamil Nadu site practice.' : 'Summarized from the TMS 602 cold- and hot-weather requirements.'} Project specs and local code govern.</div>
          </motion.div>
        )}
      </SectionCard>
    </>
  )

  const results = (
    <ResultsCard title={`${mortarLabel(mortarType)} recipe`} loading={isFetching} error={error}
      actions={<ResultActions tool="mortar" inputs={{ ...mortarRequest, ...weatherRequest }} suggestedTitle={`${mortarLabel(mortarType)} batch`} />}>
      {mix && (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {part('Cement', mix.cement_m3, mix.portland_bags, 'bags (50 kg)')}
            {mix.practice !== 'india' && part('Hydrated lime', mix.lime_m3, mix.lime_bags, 'bags')}
            {part(mix.practice === 'india' ? 'Sand (M-sand / P-sand)' : 'Masonry sand', mix.sand_m3)}
          </div>
          <TakeoffTable rows={mix.practice === 'india' ? [
            { group: 'Proportions by volume' },
            { label: 'Cement : sand', value: mix.proportion ?? mortarType, note: 'dry volume x 1.33' },
            { group: 'This batch' },
            { label: 'Mortar made', value: showSmallVolume(batchM3, units.system) },
            { label: 'Sand', value: units.bulk(mix.sand_m3) },
            { label: 'Water', value: 'to workability', note: 'add gradually' },
          ] : [
            { group: 'Proportions by volume' },
            { label: 'Cement : lime : sand', value: `1 : ${fractionText(mix.mortar_type.lime_parts, 4)} : ${fractionText(mix.mortar_type.sand_parts, 4)}`, note: 'ASTM C270' },
            { label: 'Masonry cement alternative', value: `${formatNumber(mix.masonry_cement_bags, 2)} bags`, note: '1 : 3 with sand' },
            { group: 'This batch' },
            { label: 'Mortar made', value: showSmallVolume(batchM3, units.system) },
            { label: 'Sand weight', value: units.tonnes(mix.sand_t), note: 'damp, loose' },
            { label: 'Water', value: 'to workability', note: 'add gradually' },
          ]} />
          <CalcNotes notes={mix.notes} />
        </>
      )}
    </ResultsCard>
  )
  return <CalcSheet inputs={inputs} results={results} />
}
