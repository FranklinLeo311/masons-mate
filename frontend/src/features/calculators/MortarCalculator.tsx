/**
 * Mortar & Weather: mix proportions for mortar types M/S/N/O scaled to a batch and shown in buckets, cubic feet or
 * shovels, plus the cold / hot weather laying rules for today's temperature and wind.
 */
import { InputNumber, Select } from 'antd'
import { useMemo, useState } from 'react'
import { useMeta } from '../../api/hooks'
import type { MortarCalcOut, WeatherOut } from '../../api/types'
import { LevelTag, SectionCard, useUnits } from '../../components/ui'
import {
  formatNumber, fractionText, M3_PER_FT3, showSmallVolume, temperatureFromC, temperatureToC, windFromKmh, windToKmh, type UnitSystem,
} from '../../utils/units'
import { CalcNotes, CalcSheet, FieldGrid, FieldGroupTitle, ResultActions, ResultsCard, TakeoffTable } from './CalcShared'
import { Field } from './Field'
import { useCalc } from './useCalc'

/** Measuring vessels per unit system, with their volume in m³. */
const measures: Record<UnitSystem, { value: string; label: string; m3: number }[]> = {
  imperial: [{ value: 'bucket5gal', label: '5-gallon buckets', m3: 0.018927 }, { value: 'cuft', label: 'Cubic feet', m3: M3_PER_FT3 }, { value: 'shovel', label: 'Shovels (approx.)', m3: 0.00425 }],
  metric: [{ value: 'bucket20', label: '20-litre buckets', m3: 0.02 }, { value: 'pan10', label: '10-litre pans', m3: 0.01 }, { value: 'shovel', label: 'Shovels (approx.)', m3: 0.00425 }],
}

/** Batch size typed in cu ft (imperial) or litres (metric) <-> m³. */
const batchToM3 = (value: number, system: UnitSystem) => (system === 'imperial' ? value * M3_PER_FT3 : value / 1000)
const batchFromM3 = (m3: number, system: UnitSystem) => (system === 'imperial' ? m3 / M3_PER_FT3 : m3 * 1000)

/** Mortar mix and laying-weather tab. */
export default function MortarCalculator({ initialInputs }: { initialInputs?: { mortar_type?: string; batch_m3?: number; temp_c?: number; wind_kmh?: number } }) {
  const units = useUnits()
  const { data: meta } = useMeta()
  const mortarTypes = meta?.mortar_types ?? []
  const [mortarType, setMortarType] = useState(initialInputs?.mortar_type ?? 'N')
  const [batchM3, setBatchM3] = useState(initialInputs?.batch_m3 ?? 6 * M3_PER_FT3)
  const [measureCode, setMeasureCode] = useState<string>()
  const [tempC, setTempC] = useState(initialInputs?.temp_c ?? 2)
  const [windKmh, setWindKmh] = useState(initialInputs?.wind_kmh ?? 16)
  const measure = measures[units.system].find((option) => option.value === measureCode) ?? measures[units.system][0]

  const mortarRequest = useMemo(() => ({ mortar_type: mortarType, batch_m3: batchM3 }), [mortarType, batchM3])
  const weatherRequest = useMemo(() => ({ temp_c: tempC, wind_kmh: windKmh }), [tempC, windKmh])
  const { data: mix, isFetching, error } = useCalc<MortarCalcOut>('mortar', mortarRequest, batchM3 > 0)
  const { data: weather } = useCalc<WeatherOut>('weather', weatherRequest)
  const selected = mortarTypes.find((mortar) => mortar.code === mortarType)

  /** One recipe tile: amount in the chosen measure, plus bags. */
  const part = (label: string, m3: number, bags?: number, bagLabel?: string) => (
    <div className="rounded-md bg-black/[.04] p-3">
      <div className="figure-label">{label}</div>
      <div className="figure">{fractionText(m3 / measure.m3, 4)}</div>
      <div className="num text-xs opacity-60">{measure.label.toLowerCase()}{bags != null ? ` · ${formatNumber(bags, 2)} ${bagLabel}` : ''}</div>
    </div>
  )

  const inputs = (
    <>
      <SectionCard title="Mortar type">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {mortarTypes.map((mortar) => (
            <button key={mortar.code} type="button" onClick={() => setMortarType(mortar.code)} aria-pressed={mortar.code === mortarType}
                    className={`cursor-pointer rounded-md border p-2 text-left ${mortar.code === mortarType ? 'border-brick bg-brick/10' : 'border-black/10 bg-transparent'}`}>
              <div className="display-title text-3xl leading-none">{mortar.code}</div>
              <div className="num text-xs opacity-60">1 : {fractionText(mortar.lime_parts, 4)} : {fractionText(mortar.sand_parts, 4)}</div>
            </button>
          ))}
        </div>
        {selected && (
          <p className="mb-0 mt-3">
            <LevelTag level="ok">{units.system === 'imperial' ? `${formatNumber(selected.strength_psi)} psi` : `${formatNumber(selected.strength_mpa, 1)} MPa`} min. 28-day</LevelTag>{' '}
            {selected.use_text}
          </p>
        )}
        <FieldGroupTitle>Batch</FieldGroupTitle>
        <FieldGrid>
          <Field label={`Batch of mortar (${units.system === 'imperial' ? 'cu ft' : 'litres'})`}>
            <InputNumber className="!w-full" min={0} value={Number(batchFromM3(batchM3, units.system).toFixed(2))}
                         onChange={(value) => setBatchM3(batchToM3(Number(value ?? 0), units.system))} />
          </Field>
          <Field label="Measure with">
            <Select value={measure.value} onChange={setMeasureCode} options={measures[units.system].map(({ value, label }) => ({ value, label }))} />
          </Field>
        </FieldGrid>
      </SectionCard>
      <SectionCard title="Laying weather">
        <FieldGrid>
          <Field label={`Air temperature (${units.system === 'imperial' ? '°F' : '°C'})`}>
            <InputNumber className="!w-full" value={Math.round(temperatureFromC(tempC, units.system))} onChange={(value) => setTempC(temperatureToC(Number(value ?? 0), units.system))} />
          </Field>
          <Field label={`Wind (${units.system === 'imperial' ? 'mph' : 'km/h'})`}>
            <InputNumber className="!w-full" min={0} value={Math.round(windFromKmh(windKmh, units.system))} onChange={(value) => setWindKmh(windToKmh(Number(value ?? 0), units.system))} />
          </Field>
        </FieldGrid>
        {weather && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2"><LevelTag level={weather.level}>{Math.round(temperatureFromC(tempC, units.system))}{units.system === 'imperial' ? '°F' : '°C'}</LevelTag><strong>{weather.title}</strong></div>
            <FieldGroupTitle>While laying</FieldGroupTitle>
            <ul className="m-0 flex flex-col gap-1 pl-5">{weather.during.map((line) => <li key={line}>{line}</li>)}</ul>
            <FieldGroupTitle>Protecting new work</FieldGroupTitle>
            <ul className="m-0 flex flex-col gap-1 pl-5">{weather.after.map((line) => <li key={line}>{line}</li>)}</ul>
            <div className="text-xs opacity-60">Summarized from the TMS 602 cold- and hot-weather requirements. Project specs and local code govern.</div>
          </div>
        )}
      </SectionCard>
    </>
  )

  const results = (
    <ResultsCard title={`Type ${mortarType} recipe`} loading={isFetching} error={error}
      actions={<ResultActions tool="mortar" inputs={{ ...mortarRequest, ...weatherRequest }} suggestedTitle={`Type ${mortarType} mortar batch`} />}>
      {mix && (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {part('Portland cement', mix.cement_m3, mix.portland_bags, 'bags')}
            {part('Hydrated lime', mix.lime_m3, mix.lime_bags, 'bags')}
            {part('Masonry sand', mix.sand_m3)}
          </div>
          <TakeoffTable rows={[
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
