/**
 * Job workspace: header with status (changeable in place), client and site details, and tabs for the job's
 * designs, estimates, saved take-offs and notes. Archive hides the job from lists (no hard delete).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, Form, Input, Modal, Select, Tabs, Tag } from 'antd'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { getData, postData, putData } from '../../api/client'
import { queryKeys, useLookups } from '../../api/hooks'
import type { DesignDetail, DesignRow, DesignTemplate, Project, TakeoffRow } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import {
  AddIcon, ArchiveIcon, BackIcon, DataTable, EditIcon, EmptyState, ErrorAlert, FormModal, IconButton, LabelValue, LoadingState,
  PageHeader, SaveIcon, SectionCard, TimeAgo,
} from '../../components/ui'
import { calculatorTools } from '../../config/app'
import { fmtDate, fmtMoney } from '../../utils/format'
import { useApiAction } from '../../utils/notify'
import { estimateColumns, NewEstimateModal } from '../estimates/estimateShared'
import { projectBody, projectFormValues, ProjectFormFields, type ProjectFormValues } from './projectShared'

/** Dialog that starts a design for this job from a template, then opens the designer. */
function NewDesignModal({ open, project, onClose }: { open: boolean; project: Project; onClose: () => void }) {
  const [form] = Form.useForm<{ name: string; template_code: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const [saving, setSaving] = useState(false)
  const { data: templates } = useQuery({ queryKey: ['design-templates'], queryFn: () => getData<DesignTemplate[]>('/design-templates'), enabled: open, staleTime: 300_000 })

  /** Creates the design and opens it. */
  const onSave = async () => {
    const values = await form.validateFields().catch(() => null)
    if (!values) return
    setSaving(true)
    const created = await runAction(() => postData<DesignDetail>('/designs', { ...values, project_id: project.public_id }), 'Design created')
    setSaving(false)
    if (!created) return
    queryClient.invalidateQueries({ queryKey: queryKeys.designs })
    queryClient.invalidateQueries({ queryKey: queryKeys.project(project.public_id) })
    onClose()
    navigate(`/designs/${created.public_id}`)
  }

  return (
    <FormModal open={open} title="New design for this job" okText="Create and open" onOk={onSave} confirmLoading={saving} onCancel={onClose} form={form}
               initialValues={{ name: `${project.name} design`, template_code: 'blank' }}>
      <Form.Item name="name" label="Design name" rules={[{ required: true }]}><Input /></Form.Item>
      <Form.Item name="template_code" label="Start from">
        <Select options={(templates ?? []).map((template) => ({ value: template.code, label: template.name, title: template.description ?? undefined }))} />
      </Form.Item>
    </FormModal>
  )
}

/** Job workspace screen. */
export default function ProjectDetailPage() {
  const { projectId = '' } = useParams()
  const navigate = useNavigate()
  const { modal } = App.useApp()
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const { can } = useAuth()
  const statuses = useLookups('project_status')
  const [editing, setEditing] = useState(false)
  const [newDesign, setNewDesign] = useState(false)
  const [newEstimate, setNewEstimate] = useState(false)
  const [notesDraft, setNotesDraft] = useState<string | null>(null)
  const [editForm] = Form.useForm<ProjectFormValues>()
  const { data: project, isLoading, error } = useQuery({ queryKey: queryKeys.project(projectId), queryFn: () => getData<Project>(`/projects/${projectId}`) })

  if (isLoading) return <LoadingState fill />
  if (error || !project) return <div className="page"><ErrorAlert title="Job not found or no longer available." /></div>
  const canWrite = can('projects:write')

  /** Saves the job with some fields changed, then refreshes the job and lists. */
  const saveProject = async (changes: Partial<ProjectFormValues>, success = 'Job saved') => {
    const body = projectBody({ ...projectFormValues(project), ...changes })
    const saved = await runAction(() => putData<Project>(`/projects/${project.public_id}`, body), success)
    if (saved) {
      queryClient.invalidateQueries({ queryKey: queryKeys.projects })
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard })
    }
    return saved
  }

  /** Validates the edit dialog and saves it. */
  const onEditSave = async () => {
    const values = await editForm.validateFields().catch(() => null)
    if (values && await saveProject(values)) setEditing(false)
  }

  /** Asks, then archives the job and goes back to the list. */
  const onArchive = () => modal.confirm({
    title: `Archive "${project.name}"?`, content: 'The job disappears from lists. Its designs and estimates are kept.', okText: 'Archive', okButtonProps: { danger: true },
    onOk: async () => {
      if (await runAction(() => postData(`/projects/${project.public_id}/archive`), 'Job archived')) {
        queryClient.invalidateQueries({ queryKey: queryKeys.projects }); queryClient.invalidateQueries({ queryKey: queryKeys.dashboard }); navigate('/projects')
      }
    },
  })

  const toolLabel = (tool: string) => calculatorTools.find((entry) => entry.key === tool)?.label ?? tool
  const designs = project.designs ?? []
  const estimates = project.estimates ?? []
  const takeoffs = project.takeoffs ?? []

  return (
    <div className="page">
      <PageHeader prefix={<IconButton tooltip="All jobs" size="middle" type="text" icon={<BackIcon />} onClick={() => navigate('/projects')} />}
        title={project.name}
        meta={canWrite
          ? <Select size="small" className="w-36" value={project.status_code} options={statuses.map((status) => ({ value: status.code, label: status.name }))}
                    onChange={(statusCode) => saveProject({ status_code: statusCode }, 'Status updated')} />
          : <Tag>{statuses.find((status) => status.code === project.status_code)?.name ?? project.status_code}</Tag>}
        extra={canWrite && <>
          <Button icon={<EditIcon />} onClick={() => { editForm.setFieldsValue(projectFormValues(project)); setEditing(true) }}>Edit details</Button>
          <Button icon={<ArchiveIcon />} danger onClick={onArchive}>Archive</Button>
        </>} />
      <SectionCard>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
          <LabelValue label="Client" value={project.client_name || '—'} />
          <LabelValue label="Phone" value={project.client_phone || '—'} />
          <LabelValue label="E-mail" value={project.client_email || '—'} />
          <LabelValue label="Site" value={project.site_address || '—'} />
          <LabelValue label="Start date" value={fmtDate(project.start_date)} />
          <LabelValue label="Quoted" value={<span className="num">{fmtMoney(project.estimate_total)}</span>} />
        </div>
      </SectionCard>
      <Tabs items={[
        { key: 'designs', label: `Designs (${designs.length})`, children: (
          <SectionCard extra={can('designs:write') && <Button size="small" type="primary" icon={<AddIcon />} onClick={() => setNewDesign(true)}>New design for this job</Button>}>
            <DataTable<DesignRow> rowKey="public_id" dataSource={designs} onRowClick={(row) => navigate(`/designs/${row.public_id}`)}
              emptyText={<EmptyState description="No designs yet. Draw the walls once and the take-off follows." />}
              columns={[{ title: 'Design', dataIndex: 'name' }, { title: 'Walls', dataIndex: 'wall_count', width: 90, align: 'right' },
                        { title: 'Bricks / blocks', dataIndex: 'unit_count', width: 130, align: 'right', render: (count: number) => <span className="num">{count.toLocaleString()}</span> },
                        { title: 'Updated', dataIndex: 'updated_at', width: 140, render: (value: string) => <TimeAgo value={value} /> }]} />
          </SectionCard>
        ) },
        { key: 'estimates', label: `Estimates (${estimates.length})`, children: (
          <SectionCard extra={can('estimates:write') && <Button size="small" type="primary" icon={<AddIcon />} onClick={() => setNewEstimate(true)}>New estimate</Button>}>
            <DataTable rowKey="public_id" dataSource={estimates} columns={estimateColumns(false)} onRowClick={(row) => navigate(`/estimates/${row.public_id}`)}
              emptyText={<EmptyState description="No estimates for this job yet." />} />
          </SectionCard>
        ) },
        { key: 'takeoffs', label: `Saved take-offs (${takeoffs.length})`, children: (
          <SectionCard extra={<Button size="small" onClick={() => navigate('/tools/wall')}>Open calculators</Button>}>
            <DataTable<TakeoffRow> rowKey="public_id" dataSource={takeoffs} onRowClick={(row) => navigate(`/tools/${row.tool}?takeoff=${row.public_id}`)}
              emptyText={<EmptyState description="Use Save to job on any calculator to keep its inputs here." />}
              columns={[{ title: 'Take-off', dataIndex: 'title' }, { title: 'Tool', dataIndex: 'tool', width: 160, render: (tool: string) => <Tag>{toolLabel(tool)}</Tag> },
                        { title: 'Saved', dataIndex: 'created_at', width: 140, render: (value: string) => <TimeAgo value={value} /> }]} />
          </SectionCard>
        ) },
        { key: 'notes', label: 'Notes', children: (
          <SectionCard>
            <Input.TextArea rows={8} value={notesDraft ?? project.notes ?? ''} onChange={(event) => setNotesDraft(event.target.value)} disabled={!canWrite}
                            placeholder="Access, materials on site, colour choices, client requests…" />
            {canWrite && <Button className="mt-3" icon={<SaveIcon />} disabled={notesDraft == null}
                                 onClick={async () => { if (await saveProject({ notes: notesDraft }, 'Notes saved')) setNotesDraft(null) }}>Save notes</Button>}
          </SectionCard>
        ) },
      ]} />
      <Modal open={editing} title="Edit job" okText="Save" onOk={onEditSave} onCancel={() => setEditing(false)} forceRender>
        <Form form={editForm} layout="vertical"><ProjectFormFields /></Form>
      </Modal>
      <NewDesignModal open={newDesign} project={project} onClose={() => setNewDesign(false)} />
      <NewEstimateModal open={newEstimate} projectId={project.public_id} onClose={() => setNewEstimate(false)} />
    </div>
  )
}
