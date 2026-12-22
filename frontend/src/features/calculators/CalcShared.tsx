/**
 * Building blocks shared by the calculator tabs: the two-column sheet layout, the field grid, the brick/block/paver
 * preset picker with "Custom size", the take-off table, and the result actions (save to a job, add to an estimate).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Form, Input, Modal, Select, Spin } from 'antd'
import { useState, type ReactNode } from 'react'
import { getData, postData } from '../../api/client'
import { queryKeys, useSetting, useUnitTypes } from '../../api/hooks'
import type { CalculatorTool, EstimateItem, Paged, ProjectRow, TakeoffRow, UnitCategory, UnitType } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import AddToEstimateModal from '../../components/AddToEstimateModal'
import { AddToEstimateIcon, SaveIcon, SectionCard } from '../../components/ui'
import { useApiAction } from '../../utils/notify'

/** Value of the preset picker when the user typed their own size. */
export const CUSTOM_UNIT = 'custom'

/** Inputs card on the left, results card on the right (stacked on narrow screens). */
export function CalcSheet({ inputs, results }: { inputs: ReactNode; results: ReactNode }) {
  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex min-w-0 flex-col gap-4">{inputs}</div>
      <div className="min-w-0 xl:sticky xl:top-2">{results}</div>
    </div>
  )
}

/** Responsive grid of form fields. */
export function FieldGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-3">{children}</div>
}

/** Small uppercase sub-heading between groups of fields. */
export function FieldGroupTitle({ children }: { children: ReactNode }) {
  return <div className="mb-2 mt-1 border-t border-dashed border-black/10 pt-3 text-[11px] font-bold uppercase tracking-wider opacity-60">{children}</div>
}

/** Preset picker for bricks / blocks / pavers of the given categories, plus "Custom size". The region chosen in
 *  Settings (India by default) and masons' own sizes come first; other regions are grouped at the end. */
export function UnitPresetSelect({ categories, value, onChange }: { categories: UnitCategory[]; value: string; onChange: (code: string, unitType?: UnitType) => void }) {
  const unitTypes = useUnitTypes().filter((unitType) => categories.includes(unitType.category))
  const region = String(useSetting<string>('region.catalog_region', 'India'))
  const local = (unitType: UnitType) => region === 'All' || !unitType.is_system || unitType.region === region
  const option = (unitType: UnitType) => ({ value: unitType.code, label: `${unitType.name}${unitType.region && !local(unitType) ? ` · ${unitType.region}` : ''}` })
  const groups = [
    ...categories.map((category) => ({
      label: category === 'brick' ? 'Bricks' : category === 'block' ? 'Blocks' : 'Pavers',
      options: unitTypes.filter((unitType) => unitType.category === category && local(unitType)).map(option),
    })),
    { label: 'Other regions', options: unitTypes.filter((unitType) => !local(unitType)).map(option) },
  ].filter((group) => group.options.length)
  return (
    <Select className="w-full" value={value} showSearch optionFilterProp="label"
            options={[...groups, { label: 'Other', options: [{ value: CUSTOM_UNIT, label: 'Custom size…' }] }]}
            onChange={(code: string) => onChange(code, unitTypes.find((unitType) => unitType.code === code))} />
  )
}

/** One row of a take-off table: a group heading, or label / value / note. */
export type TakeoffTableRow = { group: string } | { label: ReactNode; value: ReactNode; note?: ReactNode }

/** Label / value / note table used under the big figures. */
export function TakeoffTable({ rows }: { rows: TakeoffTableRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <tbody>
          {rows.map((row, index) => ('group' in row
            ? <tr key={index}><td colSpan={3} className="bg-black/[.04] px-2 py-1.5 text-[11px] font-bold uppercase tracking-wider opacity-70">{row.group}</td></tr>
            : <tr key={index} className="border-b border-black/[.06]">
                <td className="px-2 py-1.5">{row.label}</td>
                <td className="num whitespace-nowrap px-2 py-1.5 text-right">{row.value}</td>
                <td className="num px-2 py-1.5 text-right text-xs opacity-60">{row.note}</td>
              </tr>))}
        </tbody>
      </table>
    </div>
  )
}

/** Results card: spinner overlay while recalculating, error banner when the server rejects the inputs. */
export function ResultsCard({ title, loading, error, actions, children }: { title: ReactNode; loading: boolean; error?: unknown; actions?: ReactNode; children: ReactNode }) {
  return (
    <SectionCard title={title} extra={loading ? <Spin size="small" /> : null}>
      <div className="flex flex-col gap-4">
        {error ? <Alert type="warning" showIcon title="Check the inputs — the take-off could not be worked out." /> : null}
        {children}
        {actions}
      </div>
    </SectionCard>
  )
}

/** Dialog that stores the current inputs as a take-off on a job. */
function SaveToJobModal({ open, tool, inputs, suggestedTitle, onClose }: { open: boolean; tool: CalculatorTool; inputs: object; suggestedTitle: string; onClose: () => void }) {
  const [form] = Form.useForm<{ project_id: string; title: string }>()
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const [saving, setSaving] = useState(false)
  const { data: projects } = useQuery({
    queryKey: [...queryKeys.projects, 'picker'],
    queryFn: () => getData<Paged<ProjectRow>>('/projects', { page_size: 100 }),
    enabled: open,
  })

  /** Validates the form and posts the take-off. */
  const onSave = async () => {
    const values = await form.validateFields().catch(() => null)
    if (!values) return
    setSaving(true)
    const saved = await runAction(() => postData<TakeoffRow>('/takeoffs', { project_id: values.project_id, tool, title: values.title, inputs }), 'Take-off saved to the job')
    setSaving(false)
    if (!saved) return
    queryClient.invalidateQueries({ queryKey: queryKeys.project(values.project_id) })
    onClose()
  }

  return (
    <Modal open={open} title="Save take-off to a job" okText="Save" onOk={onSave} confirmLoading={saving} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ title: suggestedTitle }}>
        <Form.Item name="project_id" label="Job" rules={[{ required: true, message: 'Pick the job' }]}>
          <Select showSearch optionFilterProp="label" placeholder="Pick a job"
                  options={(projects?.items ?? []).map((project) => ({ value: project.public_id, label: `${project.name}${project.client_name ? ` · ${project.client_name}` : ''}` }))} />
        </Form.Item>
        <Form.Item name="title" label="Title" rules={[{ required: true }]}><Input /></Form.Item>
      </Form>
    </Modal>
  )
}

/** "Save to job" and "Add to estimate" buttons for a calculator result. */
export function ResultActions({ tool, inputs, items, suggestedTitle }: { tool: CalculatorTool; inputs: object; items?: EstimateItem[]; suggestedTitle: string }) {
  const { can } = useAuth()
  const [saveOpen, setSaveOpen] = useState(false)
  const [estimateOpen, setEstimateOpen] = useState(false)
  return (
    <div className="flex flex-wrap gap-2">
      {items && can('estimates:write') && (
        <Button type="primary" icon={<AddToEstimateIcon />} disabled={!items.length} onClick={() => setEstimateOpen(true)}>Add to estimate</Button>
      )}
      {can('projects:write') && <Button icon={<SaveIcon />} onClick={() => setSaveOpen(true)}>Save to job</Button>}
      <SaveToJobModal open={saveOpen} tool={tool} inputs={inputs} suggestedTitle={suggestedTitle} onClose={() => setSaveOpen(false)} />
      {items && <AddToEstimateModal open={estimateOpen} items={items} suggestedTitle={suggestedTitle} onClose={() => setEstimateOpen(false)} />}
    </div>
  )
}

/** Notes returned by the server, as a muted bullet list. */
export function CalcNotes({ notes }: { notes?: string[] }) {
  if (!notes?.length) return null
  return <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-xs opacity-70">{notes.map((note) => <li key={note}>{note}</li>)}</ul>
}
