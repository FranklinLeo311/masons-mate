/**
 * Pieces shared by the estimate screens, the job screen and the dashboard: estimate table columns,
 * the "New estimate" dialog and the totals maths used while editing.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Form, Input, Select } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getData, postData } from '../../api/client'
import { queryKeys } from '../../api/hooks'
import type { EstimateDetail, EstimateLine, EstimateRow, Paged, ProjectRow } from '../../api/types'
import { FormModal, LookupTag, SecondaryText } from '../../components/ui'
import { fmtDate, fmtMoney } from '../../utils/format'
import { useApiAction } from '../../utils/notify'

/** Columns of an estimate list; `showProject` adds the job column. */
export function estimateColumns(showProject = true): ColumnsType<EstimateRow> {
  return [
    { title: 'No.', dataIndex: 'estimate_number', width: 110, render: (number: string) => <span className="num">{number}</span> },
    { title: 'Title', dataIndex: 'title', render: (title: string, row) => <div><div className="font-medium">{title}</div><SecondaryText small>{row.client_name}</SecondaryText></div> },
    ...(showProject ? [{ title: 'Job', dataIndex: 'project_name', width: 170 }] : []),
    { title: 'Date', dataIndex: 'estimate_date', width: 110, render: (value: string) => fmtDate(value) },
    { title: 'Status', dataIndex: 'status_code', width: 110, render: (code: string) => <LookupTag type="estimate_status" code={code} /> },
    { title: 'Total', dataIndex: 'total_amount', width: 130, align: 'right', render: (total: number, row) => <span className="num font-medium">{fmtMoney(total, row.currency)}</span> },
  ]
}

/** Subtotal, markup, tax and total for lines being edited (same maths as the server). */
export function estimateTotals(lines: EstimateLine[], markupPct: number, taxPct: number) {
  const subtotal = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unit_price) || 0), 0)
  const markup = (subtotal * (Number(markupPct) || 0)) / 100
  const tax = ((subtotal + markup) * (Number(taxPct) || 0)) / 100
  return { subtotal, markup, tax, total: subtotal + markup + tax }
}

/** "New estimate" dialog; `projectId` links it to a job. Opens the estimate when created. */
export function NewEstimateModal({ open, projectId, onClose }: { open: boolean; projectId?: string; onClose: () => void }) {
  const [form] = Form.useForm<{ title: string; client_name?: string; project_id?: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const [saving, setSaving] = useState(false)
  const { data: projects } = useQuery({
    queryKey: [...queryKeys.projects, 'picker'], queryFn: () => getData<Paged<ProjectRow>>('/projects', { page_size: 100 }), enabled: open && !projectId,
  })

  /** Validates and creates the estimate. */
  const onSave = async () => {
    const values = await form.validateFields().catch(() => null)
    if (!values) return
    setSaving(true)
    const created = await runAction(() => postData<EstimateDetail>('/estimates', { ...values, project_id: projectId ?? values.project_id ?? null }), (estimate) => `${estimate.estimate_number} created`)
    setSaving(false)
    if (!created) return
    queryClient.invalidateQueries({ queryKey: queryKeys.estimates })
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard })
    if (projectId) queryClient.invalidateQueries({ queryKey: queryKeys.project(projectId) })
    onClose()
    navigate(`/estimates/${created.public_id}`)
  }

  return (
    <FormModal open={open} title="New estimate" okText="Create estimate" onOk={onSave} confirmLoading={saving} onCancel={onClose} form={form}>
      <Form.Item name="title" label="Title" rules={[{ required: true, message: 'Give the estimate a title' }]}><Input placeholder="Brick veneer, front elevation" /></Form.Item>
      {!projectId && (
        <Form.Item name="project_id" label="Job (optional)">
          <Select allowClear showSearch optionFilterProp="label" options={(projects?.items ?? []).map((project) => ({ value: project.public_id, label: project.name }))} />
        </Form.Item>
      )}
      <Form.Item name="client_name" label="Client (optional)"><Input /></Form.Item>
    </FormModal>
  )
}
