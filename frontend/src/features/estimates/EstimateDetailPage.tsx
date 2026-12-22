/**
 * Estimate editor: header (title, client, job, dates, currency, markup, tax, status, notes), an editable lines grid
 * with live totals, Save (optionally remembering changed prices in the price book), Copy as text, and a printable
 * quote preview. Archive hides the estimate (no hard delete).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, Checkbox, DatePicker, Dropdown, Input, InputNumber, Modal, Select } from 'antd'
import dayjs from 'dayjs'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { getData, postData, putData } from '../../api/client'
import { queryKeys, useLookups, useMeta } from '../../api/hooks'
import type { EstimateDetail, EstimateIn, EstimateLine, Paged, ProjectRow } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import {
  AddIcon, ArchiveIcon, BackIcon, CopyIcon, DataTable, DeleteIcon, ErrorAlert, IconButton, LoadingState, PageHeader, PrintIcon,
  SaveIcon, SectionCard,
} from '../../components/ui'
import { fmtMoney, isRupee, rupeesInWords } from '../../utils/format'
import { useApiAction } from '../../utils/notify'
import { unitCodeLabels } from '../../utils/units'
import { estimateTotals } from './estimateShared'
import QuotePrint from './QuotePrint'

/** A line being edited, with a stable client-side key. */
type EditableLine = EstimateLine & { key: string }
/** Header fields being edited. */
type HeaderDraft = Omit<EstimateIn, 'lines' | 'remember_prices'>

let lineKeySeed = 0
/** Gives a line a unique key for the grid. */
const withKey = (line: EstimateLine): EditableLine => ({ ...line, key: `line-${++lineKeySeed}` })

/** Header fields of a loaded estimate. */
const headerOf = (estimate: EstimateDetail): HeaderDraft => ({
  title: estimate.title, client_name: estimate.client_name, project_id: estimate.project_id, estimate_date: estimate.estimate_date,
  valid_until: estimate.valid_until, currency: estimate.currency, markup_pct: estimate.markup_pct, tax_pct: estimate.tax_pct,
  status_code: estimate.status_code, notes: estimate.notes,
})

/** Estimate editor screen. */
export default function EstimateDetailPage() {
  const { estimateId = '' } = useParams()
  const navigate = useNavigate()
  const { modal, message } = App.useApp()
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const { can } = useAuth()
  const { data: meta } = useMeta()
  const statuses = useLookups('estimate_status')
  const canWrite = can('estimates:write')
  const [header, setHeader] = useState<HeaderDraft | null>(null)
  const [lines, setLines] = useState<EditableLine[]>([])
  const [dirty, setDirty] = useState(false)
  const [rememberPrices, setRememberPrices] = useState(false)
  const [saving, setSaving] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  const [copyText, setCopyText] = useState<string | null>(null)

  const { data: estimate, isLoading, error } = useQuery({ queryKey: queryKeys.estimate(estimateId), queryFn: () => getData<EstimateDetail>(`/estimates/${estimateId}`) })
  const { data: projects } = useQuery({ queryKey: [...queryKeys.projects, 'picker'], queryFn: () => getData<Paged<ProjectRow>>('/projects', { page_size: 100 }) })

  // Load (or reload after save) the server copy into the editor unless there are unsaved edits.
  useEffect(() => {
    if (!estimate || dirty) return
    setHeader(headerOf(estimate)); setLines(estimate.lines.map(withKey))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estimate])

  const totals = useMemo(() => estimateTotals(lines, header?.markup_pct ?? 0, header?.tax_pct ?? 0), [lines, header?.markup_pct, header?.tax_pct])
  const laborMaterials = (meta?.materials ?? []).filter((material) => material.category === 'labor')

  if (isLoading || (estimate && !header)) return <LoadingState fill />
  if (error || !estimate || !header) return <div className="page"><ErrorAlert title="Estimate not found or no longer available." /></div>
  const money = (value: number) => fmtMoney(value, header.currency)

  /** Changes header fields and marks the estimate as edited. */
  const editHeader = (patch: Partial<HeaderDraft>) => { setHeader({ ...header, ...patch }); setDirty(true) }
  /** Changes one line. */
  const editLine = (key: string, patch: Partial<EstimateLine>) => { setLines((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row))); setDirty(true) }
  /** Appends a line. */
  const addLine = (line: EstimateLine) => { setLines((rows) => [...rows, withKey(line)]); setDirty(true) }

  /** Saves header and lines, then refreshes lists. */
  const onSave = async () => {
    setSaving(true)
    const body: EstimateIn = { ...header, lines: lines.map(({ key: _key, line_total: _total, ...line }) => line), remember_prices: rememberPrices }
    const saved = await runAction(() => putData<EstimateDetail>(`/estimates/${estimate.public_id}`, body), (result) => `${result.estimate_number} saved`)
    setSaving(false)
    if (!saved) return
    setDirty(false)
    queryClient.setQueryData(queryKeys.estimate(estimate.public_id), saved)
    setHeader(headerOf(saved)); setLines(saved.lines.map(withKey))
    queryClient.invalidateQueries({ queryKey: queryKeys.estimates })
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard })
    queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    if (rememberPrices) queryClient.invalidateQueries({ queryKey: queryKeys.meta })
  }

  /** Fetches the plain-text quote and copies it (falls back to a selectable box). */
  const onCopy = async () => {
    if (dirty) { message.warning('Save first: the text is built from the saved estimate.'); return }
    const result = await runAction(() => getData<{ text: string }>(`/estimates/${estimate.public_id}/text`))
    if (!result) return
    try { await navigator.clipboard.writeText(result.text); message.success('Estimate copied. Paste it into an e-mail or message.') }
    catch { setCopyText(result.text) }
  }

  /** Asks, then archives the estimate. */
  const onArchive = () => modal.confirm({
    title: `Archive ${estimate.estimate_number}?`, content: 'It disappears from lists; nothing is deleted.', okText: 'Archive', okButtonProps: { danger: true },
    onOk: async () => {
      if (await runAction(() => postData(`/estimates/${estimate.public_id}/archive`), 'Estimate archived')) {
        queryClient.invalidateQueries({ queryKey: queryKeys.estimates }); queryClient.invalidateQueries({ queryKey: queryKeys.dashboard }); navigate('/estimates')
      }
    },
  })

  const unitOptions = Object.entries(unitCodeLabels).map(([value, label]) => ({ value, label }))

  return (
    <div className="page">
      <PageHeader prefix={<IconButton tooltip="All estimates" size="middle" type="text" icon={<BackIcon />} onClick={() => navigate('/estimates')} />}
        title={<span><span className="num opacity-60">{estimate.estimate_number}</span> · {header.title}</span>}
        meta={dirty ? <span className="text-xs text-amber-600">Unsaved changes</span> : null}
        extra={<>
          <Button icon={<CopyIcon />} onClick={onCopy}>Copy as text</Button>
          <Button icon={<PrintIcon />} onClick={() => setPrintOpen(true)}>Print quote</Button>
          {canWrite && <Button icon={<ArchiveIcon />} danger onClick={onArchive}>Archive</Button>}
          {canWrite && <Button type="primary" icon={<SaveIcon />} loading={saving} disabled={!dirty} onClick={onSave}>Save</Button>}
        </>} />

      <SectionCard>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <HeaderField label="Title"><Input value={header.title} disabled={!canWrite} onChange={(event) => editHeader({ title: event.target.value })} /></HeaderField>
          <HeaderField label="Client"><Input value={header.client_name ?? ''} disabled={!canWrite} onChange={(event) => editHeader({ client_name: event.target.value })} /></HeaderField>
          <HeaderField label="Job">
            <Select allowClear showSearch optionFilterProp="label" value={header.project_id ?? undefined} disabled={!canWrite} onChange={(value) => editHeader({ project_id: value ?? null })}
                    options={(projects?.items ?? []).map((project) => ({ value: project.public_id, label: project.name }))} />
          </HeaderField>
          <HeaderField label="Status">
            <Select value={header.status_code} disabled={!canWrite} onChange={(value) => editHeader({ status_code: value })} options={statuses.map((status) => ({ value: status.code, label: status.name }))} />
          </HeaderField>
          <HeaderField label="Date">
            <DatePicker className="w-full" format="MM/DD/YYYY" allowClear={false} disabled={!canWrite} value={dayjs(header.estimate_date)}
                        onChange={(value) => value && editHeader({ estimate_date: value.format('YYYY-MM-DD') })} />
          </HeaderField>
          <HeaderField label="Valid until">
            <DatePicker className="w-full" format="MM/DD/YYYY" disabled={!canWrite} value={header.valid_until ? dayjs(header.valid_until) : null}
                        onChange={(value) => editHeader({ valid_until: value ? value.format('YYYY-MM-DD') : null })} />
          </HeaderField>
          <HeaderField label="Currency symbol"><Input maxLength={4} value={header.currency} disabled={!canWrite} onChange={(event) => editHeader({ currency: event.target.value })} /></HeaderField>
        </div>
      </SectionCard>

      <SectionCard title="Lines" extra={canWrite && (
        <div className="flex gap-2">
          <Button size="small" icon={<AddIcon />} onClick={() => addLine({ item_code: null, description: 'Item', quantity: 1, unit_code: 'ea', unit_price: 0, source: 'manual' })}>Add line</Button>
          <Dropdown disabled={!laborMaterials.length} menu={{
            items: laborMaterials.map((material) => ({ key: material.code, label: `${material.name} · ${fmtMoney(material.price, header.currency)}/${unitCodeLabels[material.unit_code] ?? material.unit_code}` })),
            onClick: ({ key }) => {
              const material = laborMaterials.find((entry) => entry.code === key)
              if (material) addLine({ item_code: material.code, description: material.name, quantity: 1, unit_code: material.unit_code, unit_price: material.price, source: 'manual' })
            },
          }}><Button size="small" icon={<AddIcon />}>Add labor</Button></Dropdown>
        </div>
      )}>
        <DataTable<EditableLine> rowKey="key" dataSource={lines} emptyText="No lines yet. Add one, or use Add to estimate on a calculator or design."
          columns={[
            { title: 'Description', dataIndex: 'description', width: 320, render: (_, line) => <Input variant="borderless" value={line.description} disabled={!canWrite} onChange={(event) => editLine(line.key, { description: event.target.value })} /> },
            { title: 'Qty', dataIndex: 'quantity', width: 110, align: 'right', render: (_, line) => <InputNumber variant="borderless" className="num !w-full" value={line.quantity} disabled={!canWrite} onChange={(value) => editLine(line.key, { quantity: Number(value ?? 0) })} /> },
            { title: 'Unit', dataIndex: 'unit_code', width: 100, render: (_, line) => <Select variant="borderless" className="w-full" value={line.unit_code} disabled={!canWrite} options={unitOptions} onChange={(value) => editLine(line.key, { unit_code: value })} /> },
            { title: 'Unit price', dataIndex: 'unit_price', width: 120, align: 'right', render: (_, line) => <InputNumber variant="borderless" className="num !w-full" min={0} step={0.01} value={line.unit_price} disabled={!canWrite} onChange={(value) => editLine(line.key, { unit_price: Number(value ?? 0) })} /> },
            { title: 'Amount', key: 'amount', width: 120, align: 'right', render: (_, line) => <span className="num font-medium">{money((Number(line.quantity) || 0) * (Number(line.unit_price) || 0))}</span> },
            ...(canWrite ? [{ key: 'remove', width: 44, render: (_: unknown, line: EditableLine) => <IconButton tooltip="Remove line" icon={<DeleteIcon />} onClick={() => { setLines((rows) => rows.filter((row) => row.key !== line.key)); setDirty(true) }} /> }] : []),
          ]} />
        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-[260px] flex-1 flex-col gap-2">
            <HeaderField label="Notes / exclusions">
              <Input.TextArea rows={4} value={header.notes ?? ''} disabled={!canWrite} onChange={(event) => editHeader({ notes: event.target.value })} />
            </HeaderField>
            {canWrite && <Checkbox checked={rememberPrices} onChange={(event) => setRememberPrices(event.target.checked)}>Remember changed prices in the price book</Checkbox>}
          </div>
          <div className="flex w-80 max-w-full flex-col gap-1.5">
            <TotalRow label="Materials & labour" value={money(totals.subtotal)} />
            <TotalRow label={<span>Overhead &amp; profit <InputNumber size="small" className="!w-20" min={0} value={header.markup_pct} disabled={!canWrite} onChange={(value) => editHeader({ markup_pct: Number(value ?? 0) })} suffix="%" /></span>} value={money(totals.markup)} />
            <TotalRow label={<span>{estimate.tax_label ?? 'Tax'} <InputNumber size="small" className="!w-20" min={0} value={header.tax_pct} disabled={!canWrite} onChange={(value) => editHeader({ tax_pct: Number(value ?? 0) })} suffix="%" /></span>} value={money(totals.tax)} />
            <div className="display-title flex justify-between border-t-2 border-current pt-2 text-3xl"><span>Total</span><span>{money(totals.total)}</span></div>
            {isRupee(header.currency) && <div className="text-right text-xs italic opacity-70">{rupeesInWords(totals.total)}</div>}
          </div>
        </div>
      </SectionCard>

      <Modal open={printOpen} onCancel={() => setPrintOpen(false)} width={860} title="Quote preview"
             footer={[<Button key="close" onClick={() => setPrintOpen(false)}>Close</Button>, <Button key="print" type="primary" icon={<PrintIcon />} onClick={() => window.print()}>Print / Save as PDF</Button>]}>
        <QuotePrint estimate={{ ...estimate, ...header }} lines={lines} totals={totals} />
      </Modal>
      <Modal open={copyText != null} onCancel={() => setCopyText(null)} footer={null} title="Copy the estimate">
        <p className="text-xs opacity-70">Your browser blocked automatic copying. The text is selected: press Ctrl+C (⌘C on a Mac).</p>
        <Input.TextArea className="num" rows={14} value={copyText ?? ''} readOnly autoFocus onFocus={(event) => event.target.select()} />
      </Modal>
    </div>
  )
}

/** Label above an editor field. */
function HeaderField({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-1"><span className="text-[13px] font-semibold opacity-70">{label}</span>{children}</div>
}

/** One label / amount row of the totals block. */
function TotalRow({ label, value }: { label: React.ReactNode; value: string }) {
  return <div className="flex items-center justify-between gap-3"><span>{label}</span><span className="num">{value}</span></div>
}
