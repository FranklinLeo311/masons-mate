/**
 * Coursing & story pole: course height for a unit, the full course nearest a target height, where sills and heads
 * land (and how far to raise or drop them), whether the wall length works out in whole/half units, and a
 * course-by-course table for marking a story pole.
 */
import { useMemo, useState } from 'react'
import { useSetting, useUnitTypes } from '../../api/hooks'
import type { CoursingCalcIn, CoursingCalcOut } from '../../api/types'
import { DataTable, Figure, FigureRow, LengthInput, LevelTag, SectionCard, useUnits } from '../../components/ui'
import { formatNumber } from '../../utils/units'
import { CalcSheet, CUSTOM_UNIT, FieldGrid, FieldGroupTitle, ResultActions, ResultsCard, UnitPresetSelect } from './CalcShared'
import { Field } from './Field'
import { useCalc } from './useCalc'

/** Adjustments under half a millimetre count as "on course". */
const ON_COURSE_MM = 0.5

/** Coursing calculator with story pole. */
export default function CoursingCalculator({ initialInputs }: { initialInputs?: Partial<CoursingCalcIn> }) {
  const units = useUnits()
  const unitTypes = useUnitTypes()
  const defaultUnit = useSetting<string>('takeoff.default_unit', 'tn-chamber')
  const [unitCode, setUnitCode] = useState(initialInputs?.unit_code ?? (initialInputs?.unit_height_mm ? CUSTOM_UNIT
    : unitTypes.some((unitType) => unitType.code === defaultUnit) ? defaultUnit : 'modular'))
  const [customSize, setCustomSize] = useState({
    unit_height_mm: initialInputs?.unit_height_mm ?? 57.2, unit_length_mm: initialInputs?.unit_length_mm ?? 193.7, joint_mm: initialInputs?.joint_mm ?? 9.5,
  })
  const [targetMm, setTargetMm] = useState<number | null>(initialInputs?.target_mm ?? 3048)
  const [sillMm, setSillMm] = useState<number | null>(initialInputs?.sill_mm ?? 914.4)
  const [headMm, setHeadMm] = useState<number | null>(initialInputs?.head_mm ?? 2133.6)
  const [wallLengthMm, setWallLengthMm] = useState<number | null>(initialInputs?.wall_length_mm ?? 5283.2)

  const preset = unitCode === CUSTOM_UNIT ? undefined : unitTypes.find((unitType) => unitType.code === unitCode)
  const size = preset ? { unit_height_mm: preset.height_mm, unit_length_mm: preset.length_mm, joint_mm: preset.joint_mm } : customSize

  /** Typing a size switches to "Custom size". */
  const editSize = (field: keyof typeof customSize, value: number | null) => {
    if (value == null) return
    setCustomSize({ ...size, [field]: value }); setUnitCode(CUSTOM_UNIT)
  }

  const request = useMemo<CoursingCalcIn>(() => ({
    unit_code: unitCode === CUSTOM_UNIT ? null : unitCode, ...size, target_mm: targetMm ?? 0, sill_mm: sillMm, head_mm: headMm, wall_length_mm: wallLengthMm,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [unitCode, size.unit_height_mm, size.unit_length_mm, size.joint_mm, targetMm, sillMm, headMm, wallLengthMm])
  const { data: result, isFetching, error } = useCalc<CoursingCalcOut>('coursing', request, !!targetMm && size.unit_height_mm > 0)

  /** Tag saying whether a landmark is on course, or how far to move it. */
  const adjustTag = (adjustMm: number) => (Math.abs(adjustMm) < ON_COURSE_MM
    ? <LevelTag level="ok">on course</LevelTag>
    : <LevelTag level="warn">{adjustMm > 0 ? 'raise' : 'drop'} {units.length(Math.abs(adjustMm), 'long', true)}</LevelTag>)

  const inputs = (
    <SectionCard title="Courses">
      <Field label="Unit"><UnitPresetSelect categories={['brick', 'block']} value={unitCode} onChange={(code) => { if (code === CUSTOM_UNIT) setCustomSize(size); setUnitCode(code) }} /></Field>
      <FieldGrid>
        <Field label="Unit height"><LengthInput scale="short" value={size.unit_height_mm} onChange={(value) => editSize('unit_height_mm', value)} /></Field>
        <Field label="Unit length"><LengthInput scale="short" value={size.unit_length_mm} onChange={(value) => editSize('unit_length_mm', value)} /></Field>
        <Field label="Joint"><LengthInput scale="short" value={size.joint_mm} onChange={(value) => editSize('joint_mm', value)} /></Field>
      </FieldGrid>
      <FieldGroupTitle>Heights to hit</FieldGroupTitle>
      <FieldGrid>
        <Field label="Top of wall"><LengthInput value={targetMm} onChange={setTargetMm} /></Field>
        <Field label="Window sill"><LengthInput value={sillMm} onChange={setSillMm} /></Field>
        <Field label="Window / door head"><LengthInput value={headMm} onChange={setHeadMm} /></Field>
      </FieldGrid>
      <FieldGroupTitle>Along the wall</FieldGroupTitle>
      <FieldGrid>
        <Field label="Wall length"><LengthInput value={wallLengthMm} onChange={setWallLengthMm} /></Field>
      </FieldGrid>
      {result && (
        <>
          <FieldGroupTitle>Landmarks</FieldGroupTitle>
          <DataTable rowKey="name" dataSource={result.landmarks}
            columns={[
              { title: 'Landmark', dataIndex: 'name', render: (name: string, landmark) => <div>{name}<div className="num text-xs opacity-60">{units.length(landmark.height_mm, 'long', true)}</div></div> },
              { title: 'Course', dataIndex: 'course', align: 'right', width: 80, render: (course: number) => <span className="num">#{course}</span> },
              { title: 'Height', dataIndex: 'course_height_mm', align: 'right', render: (height: number) => <span className="num">{units.length(height, 'long', true)}</span> },
              { title: 'Adjust', dataIndex: 'adjust_mm', render: adjustTag },
            ]} />
          {result.bond && (
            <div className="mt-3 flex flex-col gap-1">
              <div>{result.bond.works ? <LevelTag level="ok">works out</LevelTag> : <LevelTag level="warn">cut needed</LevelTag>}{' '}
                {formatNumber(result.bond.whole_units)} full units{result.bond.cut_mm > 1 ? ` + a cut of ${units.length(result.bond.cut_mm, 'short')}` : ''} per course.</div>
              {!result.bond.works && <div className="text-xs opacity-70">To avoid cuts, make the wall {units.length(result.bond.shorter_mm, 'long', true)} ({formatNumber(result.bond.shorter_units, 1)} units) or {units.length(result.bond.longer_mm, 'long', true)} ({formatNumber(result.bond.longer_units, 1)} units).</div>}
            </div>
          )}
        </>
      )}
    </SectionCard>
  )

  const results = (
    <ResultsCard title="Story pole" loading={isFetching} error={error}
      actions={<ResultActions tool="coursing" inputs={request} suggestedTitle={`Coursing to ${units.length(targetMm)}`} />}>
      {result && (
        <>
          <FigureRow>
            <Figure label="Courses to top" value={formatNumber(result.best_courses)}
                    note={Math.abs(result.diff_mm) < ON_COURSE_MM ? 'exact, no joint change'
                      : result.joint_adjust_ok
                        ? `${result.joint_adjust_mm > 0 ? 'open' : 'close'} each bed joint ${units.length(Math.abs(result.joint_adjust_mm), 'short')}`
                        : `${result.diff_mm > 0 ? '+' : '−'}${units.length(Math.abs(result.diff_mm), 'long', true)}: change the height`} />
            <Figure label="Course height" value={units.length(result.course_height_mm, 'short')} note={result.step_label} accent="chalk" />
            <Figure label={`Courses per ${units.system === 'imperial' ? 'foot' : 'metre'}`} value={formatNumber(units.system === 'imperial' ? result.courses_per_m * 0.3048 : result.courses_per_m, 2)} accent="muted" />
          </FigureRow>
          <div className="max-h-[440px] overflow-auto rounded-md border border-black/10">
            <table className="num w-full border-collapse text-[13px]">
              <thead className="sticky top-0 bg-[var(--ant-color-bg-container)]">
                <tr className="text-left text-[11px] uppercase tracking-wider opacity-70"><th className="px-3 py-1.5">Course</th><th className="px-3 py-1.5">Height to top</th><th className="px-3 py-1.5" /></tr>
              </thead>
              <tbody>
                {result.pole.map((row) => (
                  <tr key={row.course} className={`border-t border-black/[.06] ${row.tag === 'top of wall' ? 'bg-brick/10 font-semibold text-brick' : row.tag ? 'bg-chalk/10 font-semibold text-chalk' : ''}`}>
                    <td className="px-3 py-1">{row.course}</td><td className="px-3 py-1">{units.length(row.height_mm, 'long', true)}</td><td className="px-3 py-1">{row.tag}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-xs opacity-60">Heights are to the top of each course including its bed joint, from the top of the footing or slab.</div>
        </>
      )}
    </ResultsCard>
  )
  return <CalcSheet inputs={inputs} results={results} />
}
