/**
 * Labour & Wages (route /labour/:tab): the site register most Tamil Nadu contractors keep in a notebook.
 * - Attendance: pick the day (and job), tap Present / Half / Absent per worker, add overtime hours, save.
 * - Workers: masons, helpers (chithal), bar benders... with their daily wage and usual site.
 * - Wages: the wage week ending on pay day (Settings > Labour): days, overtime, earned, advances, paid and balance;
 *   give an advance, pay one worker or settle everyone, and undo a payment entered by mistake.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Badge, Button, DatePicker, Form, Input, InputNumber, Popconfirm, Segmented, Select, Switch, Tabs, Tag } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, getData, postData, putData } from '../../api/client'
import { queryKeys, useLookups } from '../../api/hooks'
import type { AttendanceDay, AttendanceStatus, Paged, ProjectRow, WageSheet, Worker, WorkerPayment } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import {
  AddIcon, AnimatedNumber, DataTable, DeleteIcon, DoneIcon, EditIcon, EmptyState, FormModal, IconButton, LoadingState, LookupTag, NextIcon,
  PageHeader, PreviousIcon, RevealItem, RevealList, SaveIcon, SectionCard, StatCard, UndoIcon, WalletIcon,
} from '../../components/ui'
import { fmtDate, fmtMoney, regionFormat, todayIso } from '../../utils/format'
import { formatNumber } from '../../utils/units'
import { useApiAction } from '../../utils/notify'
import { palette } from '../../utils/colors'

const statusOptions: { value: AttendanceStatus; label: string; short: string; color: string }[] = [
  { value: 'present', label: 'Present', short: 'P', color: palette.ok },
  { value: 'half', label: 'Half day', short: 'H', color: palette.warn },
  { value: 'absent', label: 'Absent', short: 'A', color: palette.bad },
]
const labourKeys = {
  workers: [...queryKeys.labour, 'workers'] as const,
  day: (date: string, project?: string) => [...queryKeys.labour, 'day', date, project ?? ''] as const,
  wages: (from: string, to: string) => [...queryKeys.labour, 'wages', from, to] as const,
  payments: (from: string, to: string) => [...queryKeys.labour, 'payments', from, to] as const,
}

/** Jobs for the site pickers. */
function useJobs() {
  return useQuery({ queryKey: [...queryKeys.projects, 'picker'], queryFn: () => getData<Paged<ProjectRow>>('/projects', { page_size: 100 }) }).data?.items ?? []
}

/** Initial-letter badge coloured by role. */
function WorkerAvatar({ name, role }: { name: string; role: string }) {
  const color = { mason: palette.primary, helper: palette.chalk }[role] ?? '#5b6670'
  return <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: color }}>{name.trim()[0]?.toUpperCase()}</span>
}

// ---------------------------------------------------------------------------------------------------- attendance
interface Mark { status: AttendanceStatus | null; ot: number }

/** Daily attendance sheet. */
function AttendanceTab({ onAddWorker }: { onAddWorker: () => void }) {
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const { can } = useAuth()
  const jobs = useJobs()
  const [date, setDate] = useState<Dayjs>(dayjs())
  const [projectId, setProjectId] = useState<string>()
  const [marks, setMarks] = useState<Record<string, Mark>>({})
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const dateText = date.format('YYYY-MM-DD')
  const { data, isLoading } = useQuery({
    queryKey: labourKeys.day(dateText, projectId),
    queryFn: () => getData<AttendanceDay>('/labour/attendance', { work_date: dateText, ...(projectId ? { project_id: projectId } : {}) }),
  })
  const isFuture = date.isAfter(dayjs(), 'day')

  // Start the sheet from what is stored for the day.
  useEffect(() => {
    if (data) setMarks(Object.fromEntries(data.workers.map((worker) => [worker.public_id, { status: worker.status_code, ot: Number(worker.ot_hours ?? 0) }])))
  }, [data])

  const workers = data?.workers ?? []
  const changed = workers.filter((worker) => {
    const mark = marks[worker.public_id]
    return mark?.status && (mark.status !== worker.status_code || mark.ot !== Number(worker.ot_hours ?? 0))
  })
  const counts = useMemo(() => {
    const values = Object.values(marks)
    const wage = workers.reduce((sum, worker) => {
      const mark = marks[worker.public_id]
      if (!mark?.status) return sum
      const factor = { present: 1, half: 0.5, absent: 0 }[mark.status]
      return sum + Number(worker.daily_wage) * factor + Number(worker.daily_wage) / 8 * mark.ot
    }, 0)
    return { present: values.filter((mark) => mark.status === 'present').length, half: values.filter((mark) => mark.status === 'half').length,
             absent: values.filter((mark) => mark.status === 'absent').length, unmarked: workers.length - values.filter((mark) => mark.status).length, wage }
  }, [marks, workers])

  /** Sets one worker's status / overtime. */
  const mark = (workerId: string, patch: Partial<Mark>) => setMarks((all) => ({ ...all, [workerId]: { ...(all[workerId] ?? { status: null, ot: 0 }), ...patch } }))

  /** Saves every changed row. */
  const save = async () => {
    setSaving(true)
    const saved = await runAction(() => putData<AttendanceDay>('/labour/attendance', {
      work_date: dateText, project_id: projectId ?? null,
      entries: changed.map((worker) => ({ worker_id: worker.public_id, status_code: marks[worker.public_id].status, ot_hours: marks[worker.public_id].ot })),
    }), `Attendance saved for ${fmtDate(dateText)}`)
    setSaving(false)
    if (saved) {
      queryClient.setQueryData(labourKeys.day(dateText, projectId), saved)
      queryClient.invalidateQueries({ queryKey: [...queryKeys.labour, 'wages'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard })
      setJustSaved(true); setTimeout(() => setJustSaved(false), 1600)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <SectionCard>
        <div className="flex flex-wrap items-center gap-2">
          <IconButton tooltip="Previous day" icon={<PreviousIcon />} onClick={() => setDate(date.subtract(1, 'day'))} />
          <DatePicker value={date} allowClear={false} format={regionFormat.dateFormat} onChange={(value) => value && setDate(value)}
                      disabledDate={(day) => day.isAfter(dayjs(), 'day')} />
          <IconButton tooltip="Next day" icon={<NextIcon />} disabled={!date.isBefore(dayjs(), 'day')} onClick={() => setDate(date.add(1, 'day'))} />
          <Button size="small" onClick={() => setDate(dayjs())} disabled={date.isSame(dayjs(), 'day')}>Today</Button>
          <span className="text-sm font-semibold">{date.format('dddd')}</span>
          <Select allowClear placeholder="All sites" className="min-w-[200px]" value={projectId} onChange={setProjectId}
                  options={jobs.map((job) => ({ value: job.public_id, label: job.name }))} />
          <div className="ml-auto flex flex-wrap gap-2">
            {statusOptions.map((option) => (
              <Tag key={option.value} color={option.value === 'present' ? 'green' : option.value === 'half' ? 'gold' : 'red'} className="!m-0">
                {option.label} <AnimatedNumber value={counts[option.value]} format={(value) => String(Math.round(value))} duration={0.4} />
              </Tag>
            ))}
            <Tag className="!m-0">Wages {fmtMoney(counts.wage, undefined, 0)}</Tag>
          </div>
        </div>
      </SectionCard>

      {isLoading ? <LoadingState label="Opening the register…" /> : !workers.length ? (
        <SectionCard><EmptyState description="No workers yet. Add your masons and helpers to start marking attendance.">
          {can('projects:write') && <Button type="primary" icon={<AddIcon />} onClick={onAddWorker}>Add worker</Button>}
        </EmptyState></SectionCard>
      ) : (
        <SectionCard title={`${workers.length} workers`} extra={can('projects:write') && (
          <Button size="small" onClick={() => setMarks((all) => Object.fromEntries(workers.map((worker) => [worker.public_id, { ...(all[worker.public_id] ?? { ot: 0 }), status: 'present' as const }])))}>
            Mark all present</Button>)}>
          <RevealList className="flex flex-col divide-y divide-black/[.06]">
            {workers.map((worker) => {
              const current = marks[worker.public_id] ?? { status: null, ot: 0 }
              return (
                <RevealItem key={worker.public_id} className="flex flex-wrap items-center gap-3 py-2">
                  <WorkerAvatar name={worker.full_name} role={worker.role_code} />
                  <div className="min-w-[150px] flex-1">
                    <div className="font-semibold">{worker.full_name}</div>
                    <div className="flex flex-wrap items-center gap-2 text-xs opacity-70"><LookupTag type="worker_role" code={worker.role_code} /> {fmtMoney(worker.daily_wage, undefined, 0)} / day</div>
                  </div>
                  <div className="flex gap-1" role="radiogroup" aria-label={`Attendance of ${worker.full_name}`}>
                    {statusOptions.map((option) => {
                      const selected = current.status === option.value
                      return (
                        <motion.button key={option.value} type="button" role="radio" aria-checked={selected} aria-label={`${option.label}: ${worker.full_name}`}
                                       disabled={!can('projects:write') || isFuture} whileTap={{ scale: 0.88 }}
                                       onClick={() => mark(worker.public_id, { status: option.value })}
                                       className="relative h-9 w-12 cursor-pointer rounded-md border text-sm font-bold disabled:cursor-not-allowed"
                                       style={{ borderColor: selected ? option.color : 'rgba(0,0,0,.12)', color: selected ? '#fff' : option.color, background: 'transparent' }}>
                          {selected && <motion.span layoutId={`mark-${worker.public_id}`} className="absolute inset-0 rounded-[5px]" style={{ background: option.color }}
                                                    transition={{ type: 'spring', stiffness: 500, damping: 35 }} />}
                          <span className="relative">{option.short}</span>
                        </motion.button>
                      )
                    })}
                  </div>
                  <InputNumber size="small" className="w-[110px]" min={0} max={12} step={0.5} value={current.ot} addonAfter="OT hrs" aria-label={`Overtime hours of ${worker.full_name}`}
                               disabled={!can('projects:write') || current.status === 'absent' || !current.status} onChange={(value) => mark(worker.public_id, { ot: Number(value ?? 0) })} />
                  <span className="num w-20 text-right text-sm">{worker.wage_amount != null ? fmtMoney(worker.wage_amount, undefined, 0) : '—'}</span>
                </RevealItem>
              )
            })}
          </RevealList>
          {can('projects:write') && (
            <div className="mt-3 flex items-center gap-3">
              <Button type="primary" icon={<SaveIcon />} loading={saving} disabled={!changed.length || isFuture} onClick={save}>
                Save attendance{changed.length ? ` (${changed.length})` : ''}</Button>
              <AnimatePresence>
                {justSaved && <motion.span initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-1 text-sm font-semibold"
                                           style={{ color: palette.ok }}><DoneIcon /> Saved</motion.span>}
              </AnimatePresence>
              {counts.unmarked > 0 && <span className="text-xs opacity-60">{counts.unmarked} not marked yet</span>}
            </div>
          )}
        </SectionCard>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------- workers
/** Worker list with add / edit / remove. */
function WorkersTab({ openNew, onOpened }: { openNew: boolean; onOpened: () => void }) {
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const { can } = useAuth()
  const roles = useLookups('worker_role')
  const jobs = useJobs()
  const [form] = Form.useForm()
  const [editing, setEditing] = useState<Partial<Worker> | null>(null)
  const [saving, setSaving] = useState(false)
  const [showInactive, setShowInactive] = useState(false)
  const { data: workers, isLoading } = useQuery({
    queryKey: [...labourKeys.workers, showInactive], queryFn: () => getData<Worker[]>('/labour/workers', { include_inactive: showInactive }),
  })

  /** Opens the dialog for a new or existing worker. */
  const openEditor = (worker: Partial<Worker>) => { setEditing(worker); form.setFieldsValue({ role_code: 'helper', daily_wage: 750, is_active: true, ...worker }) }
  // "Add worker" pressed on the attendance tab.
  useEffect(() => { if (openNew) { openEditor({}); onOpened() } // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNew])

  /** Refreshes every labour list. */
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.labour })

  /** Saves the dialog (POST new, PUT existing). */
  const onSave = async () => {
    const values = await form.validateFields().catch(() => null)
    if (!values || !editing) return
    setSaving(true)
    const saved = await runAction(() => (editing.public_id ? putData(`/labour/workers/${editing.public_id}`, values) : postData('/labour/workers', values)),
                                  `${values.full_name} saved`)
    setSaving(false)
    if (saved) { setEditing(null); refresh() }
  }

  /** Removes a worker added by mistake (archived). */
  const remove = async (worker: Worker) => {
    if (await runAction(() => api.delete(`/labour/workers/${worker.public_id}`), `${worker.full_name} removed`)) refresh()
  }

  if (isLoading) return <LoadingState />
  return (
    <SectionCard extra={<div className="flex items-center gap-3">
      <span className="text-xs">Show inactive <Switch size="small" checked={showInactive} onChange={setShowInactive} /></span>
      {can('projects:write') && <Button size="small" type="primary" icon={<AddIcon />} onClick={() => openEditor({})}>Add worker</Button>}
    </div>}>
      <DataTable<Worker> rowKey="public_id" dataSource={workers} rowClassName={(worker) => (worker.is_active ? '' : 'opacity-50')}
        columns={[
          { title: 'Name', dataIndex: 'full_name', render: (name: string, worker) => <div className="flex items-center gap-2"><WorkerAvatar name={name} role={worker.role_code} />{name}</div> },
          { title: 'Role', dataIndex: 'role_code', width: 170, render: (code: string) => <LookupTag type="worker_role" code={code} /> },
          { title: 'Phone', dataIndex: 'phone', width: 140 },
          { title: 'Wage / day', dataIndex: 'daily_wage', width: 120, align: 'right', render: (wage: number) => <span className="num">{fmtMoney(wage, undefined, 0)}</span> },
          { title: 'Usual site', dataIndex: 'project_name', width: 180 },
          { key: 'actions', width: 84, render: (_, worker) => can('projects:write') && (
            <div className="flex">
              <IconButton tooltip="Edit" icon={<EditIcon />} onClick={() => openEditor(worker)} />
              <Popconfirm title={`Remove ${worker.full_name}?`} description="Their attendance and payments are kept." okText="Remove" onConfirm={() => remove(worker)}>
                <IconButton tooltip="Remove" icon={<DeleteIcon />} />
              </Popconfirm>
            </div>) },
        ]} />
      <FormModal open={!!editing} form={form} title={editing?.public_id ? 'Edit worker' : 'Add worker'} okText="Save" onOk={onSave} confirmLoading={saving} onCancel={() => setEditing(null)}>
        <Form.Item name="full_name" label="Name" rules={[{ required: true, message: 'Enter the name' }]}><Input autoFocus /></Form.Item>
        <div className="grid grid-cols-2 gap-3">
          <Form.Item name="role_code" label="Role"><Select options={roles.map((role) => ({ value: role.code, label: role.name }))} /></Form.Item>
          <Form.Item name="daily_wage" label="Wage per day" rules={[{ required: true }]}><InputNumber className="!w-full" min={0} step={50} prefix={regionFormat.currency} /></Form.Item>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Form.Item name="phone" label="Phone"><Input inputMode="tel" /></Form.Item>
          <Form.Item name="project_id" label="Usual site"><Select allowClear options={jobs.map((job) => ({ value: job.public_id, label: job.name }))} /></Form.Item>
        </div>
        <Form.Item name="notes" label="Notes"><Input.TextArea rows={2} /></Form.Item>
        <Form.Item name="is_active" label="Working with us" valuePropName="checked"><Switch /></Form.Item>
      </FormModal>
    </SectionCard>
  )
}

// ---------------------------------------------------------------------------------------------------- wages
/** Weekly wage sheet, advances and payments. */
function WagesTab() {
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const { can } = useAuth()
  const [form] = Form.useForm()
  const [anchor, setAnchor] = useState<string | null>(null)       // any day inside the week shown (null = this week)
  const [advanceOpen, setAdvanceOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const { data: sheet, isLoading } = useQuery({
    queryKey: [...queryKeys.labour, 'wages', anchor ?? 'current'],
    queryFn: () => getData<WageSheet>('/labour/wages', anchor ? { date_from: anchor } : {}),
  })
  const from = sheet?.date_from ?? todayIso()
  const to = sheet?.date_to ?? todayIso()
  const { data: payments } = useQuery({ queryKey: labourKeys.payments(from, to), queryFn: () => getData<WorkerPayment[]>('/labour/payments', { date_from: from, date_to: to }), enabled: !!sheet })
  const { data: workers } = useQuery({ queryKey: labourKeys.workers, queryFn: () => getData<Worker[]>('/labour/workers') })

  /** Moves the sheet one week back / forward. */
  const shift = (weeks: number) => setAnchor(dayjs(from).add(weeks * 7, 'day').format('YYYY-MM-DD'))
  /** Refreshes the sheet and payments. */
  const refresh = () => { queryClient.invalidateQueries({ queryKey: queryKeys.labour }); queryClient.invalidateQueries({ queryKey: queryKeys.dashboard }) }

  /** Pays the balance of some (or all) workers. */
  const settle = async (workerIds?: string[]) => {
    setBusy(true)
    const result = await runAction(() => postData<{ settled_workers: number; amount: number }>('/labour/wages/settle', { date_from: from, date_to: to, ...(workerIds ? { worker_ids: workerIds } : {}) }),
                                   (response) => `Paid ${fmtMoney(response.amount, undefined, 0)} to ${response.settled_workers} worker${response.settled_workers === 1 ? '' : 's'}`)
    setBusy(false)
    if (result) refresh()
  }

  /** Records an advance from the dialog. */
  const giveAdvance = async () => {
    const values = await form.validateFields().catch(() => null)
    if (!values) return
    setBusy(true)
    const saved = await runAction(() => postData('/labour/payments', { ...values, pay_date: values.pay_date.format('YYYY-MM-DD') }), 'Advance recorded')
    setBusy(false)
    if (saved) { setAdvanceOpen(false); refresh() }
  }

  /** Undoes a payment. */
  const undo = async (payment: WorkerPayment) => { if (await runAction(() => api.delete(`/labour/payments/${payment.public_id}`), 'Payment removed')) refresh() }

  const totals = sheet?.totals
  return (
    <div className="flex flex-col gap-3">
      <SectionCard>
        <div className="flex flex-wrap items-center gap-2">
          <IconButton tooltip="Previous week" icon={<PreviousIcon />} onClick={() => shift(-1)} />
          <span className="num font-semibold">{fmtDate(from)} → {fmtDate(to)}</span>
          <IconButton tooltip="Next week" icon={<NextIcon />} disabled={dayjs(to).isAfter(dayjs(), 'day')} onClick={() => shift(1)} />
          <Button size="small" disabled={!anchor} onClick={() => setAnchor(null)}>This week</Button>
          <span className="text-xs opacity-60">Pay day: {dayjs(to).format('dddd')}</span>
          {can('projects:write') && <div className="ml-auto flex gap-2">
            <Button icon={<WalletIcon />} onClick={() => { setAdvanceOpen(true); form.setFieldsValue({ pay_date: dayjs(), kind: 'advance', amount: 500 }) }}>Give advance</Button>
            <Popconfirm title="Pay every balance for this week?" description={totals ? `${fmtMoney(totals.balance, undefined, 0)} in total` : undefined} okText="Pay" onConfirm={() => settle()}>
              <Button type="primary" loading={busy} disabled={!totals || totals.balance <= 0}>Pay all balances</Button>
            </Popconfirm>
          </div>}
        </div>
      </SectionCard>
      {totals && (
        <RevealList className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <RevealItem><StatCard title="Days worked" value={totals.days_worked} precision={1} /></RevealItem>
          <RevealItem><StatCard title="Earned" value={fmtMoney(totals.earned, undefined, 0)} /></RevealItem>
          <RevealItem><StatCard title="Advances" value={fmtMoney(totals.advances, undefined, 0)} color={palette.warn} /></RevealItem>
          <RevealItem><StatCard title="Balance to pay" value={fmtMoney(totals.balance, undefined, 0)} color={totals.balance > 0 ? palette.primary : palette.ok} /></RevealItem>
        </RevealList>
      )}
      <SectionCard title="Wage sheet">
        {isLoading ? <LoadingState /> : (
          <DataTable rowKey="worker_id" dataSource={sheet?.rows ?? []} locale={{ emptyText: 'No attendance or payments this week' }}
            columns={[
              { title: 'Worker', dataIndex: 'full_name', render: (name: string, row) => <div className="flex items-center gap-2"><WorkerAvatar name={name} role={row.role_code} />{name}</div> },
              { title: 'Days', key: 'days', width: 110, render: (_, row) => <span className="num">{formatNumber(row.days_worked, 1)} <span className="text-xs opacity-60">({row.present_days}P {row.half_days}H)</span></span> },
              { title: 'OT hrs', dataIndex: 'ot_hours', width: 70, align: 'right' },
              { title: 'Earned', dataIndex: 'earned', width: 110, align: 'right', render: (value: number) => <span className="num">{fmtMoney(value, undefined, 0)}</span> },
              { title: 'Advance', dataIndex: 'advances', width: 100, align: 'right', render: (value: number) => <span className="num">{value ? fmtMoney(value, undefined, 0) : '—'}</span> },
              { title: 'Paid', dataIndex: 'paid', width: 100, align: 'right', render: (value: number) => <span className="num">{value ? fmtMoney(value, undefined, 0) : '—'}</span> },
              { title: 'Balance', dataIndex: 'balance', width: 110, align: 'right', render: (value: number) => <span className="num font-semibold" style={{ color: value > 0 ? palette.primary : palette.ok }}>{fmtMoney(value, undefined, 0)}</span> },
              { key: 'pay', width: 100, render: (_, row) => can('projects:write') && row.balance > 0 && (
                <Popconfirm title={`Pay ${row.full_name} ${fmtMoney(row.balance, undefined, 0)}?`} okText="Pay" onConfirm={() => settle([row.worker_id])}>
                  <Button size="small">Pay</Button>
                </Popconfirm>) },
            ]} />
        )}
      </SectionCard>
      <SectionCard title={<span>Payments this week <Badge count={payments?.length ?? 0} color={palette.chalk} /></span>}>
        <DataTable rowKey="public_id" dataSource={payments ?? []} locale={{ emptyText: 'No payments yet' }}
          columns={[
            { title: 'Date', dataIndex: 'pay_date', width: 120, render: (value: string) => fmtDate(value) },
            { title: 'Worker', dataIndex: 'full_name' },
            { title: 'Type', dataIndex: 'kind', width: 100, render: (kind: string) => <Tag color={kind === 'advance' ? 'gold' : kind === 'wage' ? 'green' : 'blue'}>{kind}</Tag> },
            { title: 'Amount', dataIndex: 'amount', width: 120, align: 'right', render: (value: number) => <span className="num">{fmtMoney(value, undefined, 0)}</span> },
            { title: 'Note', dataIndex: 'note' },
            { key: 'undo', width: 50, render: (_, payment) => can('projects:write') && (
              <Popconfirm title="Remove this payment?" okText="Remove" onConfirm={() => undo(payment)}><IconButton tooltip="Undo" icon={<UndoIcon />} /></Popconfirm>) },
          ]} />
      </SectionCard>
      <FormModal open={advanceOpen} form={form} title="Give an advance" okText="Save" onOk={giveAdvance} confirmLoading={busy} onCancel={() => setAdvanceOpen(false)}>
        <Form.Item name="worker_id" label="Worker" rules={[{ required: true, message: 'Pick the worker' }]}>
          <Select showSearch optionFilterProp="label" options={(workers ?? []).map((worker) => ({ value: worker.public_id, label: worker.full_name }))} />
        </Form.Item>
        <div className="grid grid-cols-3 gap-3">
          <Form.Item name="amount" label="Amount" rules={[{ required: true }]}><InputNumber className="!w-full" min={1} step={100} prefix={regionFormat.currency} /></Form.Item>
          <Form.Item name="pay_date" label="Date" rules={[{ required: true }]}><DatePicker className="!w-full" format={regionFormat.dateFormat} disabledDate={(day) => day.isAfter(dayjs(), 'day')} /></Form.Item>
          <Form.Item name="kind" label="Type"><Segmented options={[{ value: 'advance', label: 'Advance' }, { value: 'bonus', label: 'Bonus' }]} /></Form.Item>
        </div>
        <Form.Item name="note" label="Note"><Input placeholder="e.g. for festival, bus fare" /></Form.Item>
      </FormModal>
    </div>
  )
}

/** Labour & Wages page. */
export default function LabourPage() {
  const { tab = 'attendance' } = useParams()
  const navigate = useNavigate()
  const [openNewWorker, setOpenNewWorker] = useState(false)
  const tabs = [
    { key: 'attendance', label: 'Attendance', children: <AttendanceTab onAddWorker={() => { setOpenNewWorker(true); navigate('/labour/workers') }} /> },
    { key: 'workers', label: 'Workers', children: <WorkersTab openNew={openNewWorker} onOpened={() => setOpenNewWorker(false)} /> },
    { key: 'wages', label: 'Wages & advances', children: <WagesTab /> },
  ]
  return (
    <div className="page">
      <PageHeader title="Labour & Wages" meta={<span className="text-sm opacity-60">Daily attendance, advances and the weekly pay</span>} />
      <Tabs activeKey={tabs.some((entry) => entry.key === tab) ? tab : 'attendance'} onChange={(key) => navigate(`/labour/${key}`)} destroyOnHidden items={tabs} />
    </div>
  )
}
