/**
 * Pieces shared by the job screens and the dashboard: job table columns, the job form fields and the
 * "New job" dialog.
 */
import { useQueryClient } from '@tanstack/react-query'
import { DatePicker, Form, Input, Select } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import dayjs from 'dayjs'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { postData } from '../../api/client'
import { queryKeys, useLookups } from '../../api/hooks'
import type { Project, ProjectIn, ProjectRow } from '../../api/types'
import { FormModal, LookupTag, SecondaryText, TimeAgo } from '../../components/ui'
import { fmtMoney } from '../../utils/format'
import { useApiAction } from '../../utils/notify'

/** Columns of a job list; `compact` drops the counts for the dashboard. */
export function projectColumns(compact = false): ColumnsType<ProjectRow> {
  return [
    { title: 'Job', dataIndex: 'name', render: (name: string, row) => <div><div className="font-medium">{name}</div><SecondaryText small>{row.site_address}</SecondaryText></div> },
    { title: 'Client', dataIndex: 'client_name', width: 170 },
    { title: 'Status', dataIndex: 'status_code', width: 120, render: (code: string) => <LookupTag type="project_status" code={code} /> },
    ...(compact ? [] : [
      { title: 'Designs', dataIndex: 'design_count', width: 90, align: 'right' as const },
      { title: 'Estimates', dataIndex: 'estimate_count', width: 95, align: 'right' as const },
      { title: 'Quoted', dataIndex: 'estimate_total', width: 120, align: 'right' as const, render: (total: number) => <span className="num">{fmtMoney(total)}</span> },
    ]),
    { title: 'Updated', dataIndex: 'updated_at', width: 130, render: (value: string) => <TimeAgo value={value} /> },
  ]
}

/** Form values of the job form (start date as a dayjs value). */
export type ProjectFormValues = Omit<ProjectIn, 'start_date'> & { start_date?: dayjs.Dayjs | null }

/** Job form values -> API body. */
export const projectBody = (values: ProjectFormValues): ProjectIn => ({ ...values, start_date: values.start_date ? values.start_date.format('YYYY-MM-DD') : null })

/** Project row -> job form values. */
export const projectFormValues = (project: Project): ProjectFormValues => ({
  name: project.name, client_name: project.client_name, client_phone: project.client_phone, client_email: project.client_email,
  site_address: project.site_address, status_code: project.status_code, notes: project.notes, start_date: project.start_date ? dayjs(project.start_date) : null,
})

/** The job form fields (used by New job and Edit job). */
export function ProjectFormFields() {
  const statuses = useLookups('project_status')
  return (
    <>
      <Form.Item name="name" label="Job name" rules={[{ required: true, message: 'Give the job a name' }]}><Input placeholder="Garden wall, 14 Elm St" /></Form.Item>
      <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
        <Form.Item name="client_name" label="Client"><Input /></Form.Item>
        <Form.Item name="status_code" label="Status"><Select options={statuses.map((status) => ({ value: status.code, label: status.name }))} /></Form.Item>
        <Form.Item name="client_phone" label="Phone"><Input /></Form.Item>
        <Form.Item name="client_email" label="E-mail" rules={[{ type: 'email' }]}><Input /></Form.Item>
      </div>
      <Form.Item name="site_address" label="Site address"><Input /></Form.Item>
      <Form.Item name="start_date" label="Start date"><DatePicker className="w-full" format="MM/DD/YYYY" /></Form.Item>
      <Form.Item name="notes" label="Notes"><Input.TextArea rows={3} /></Form.Item>
    </>
  )
}

/** "New job" dialog; opens the new job when saved. */
export function NewProjectModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [form] = Form.useForm<ProjectFormValues>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const [saving, setSaving] = useState(false)

  /** Validates and creates the job. */
  const onSave = async () => {
    const values = await form.validateFields().catch(() => null)
    if (!values) return
    setSaving(true)
    const created = await runAction(() => postData<Project>('/projects', projectBody(values)), 'Job created')
    setSaving(false)
    if (!created) return
    queryClient.invalidateQueries({ queryKey: queryKeys.projects })
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard })
    onClose()
    navigate(`/projects/${created.public_id}`)
  }

  return (
    <FormModal open={open} title="New job" okText="Create job" onOk={onSave} confirmLoading={saving} onCancel={onClose} form={form} initialValues={{ status_code: 'lead' }}>
      <ProjectFormFields />
    </FormModal>
  )
}
