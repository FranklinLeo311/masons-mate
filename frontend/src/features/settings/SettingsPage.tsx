/**
 * Settings (route /settings/:tab): business settings grouped by category, the pick lists (statuses, bond patterns,
 * paver patterns...), and user accounts. Bricks, blocks and prices live on the Bricks & Prices screen.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Form, Input, InputNumber, Select, Switch, Tabs, Tag } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { getData, postData, putData } from '../../api/client'
import { queryKeys } from '../../api/hooks'
import type { Lookup, Setting, User } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { AddIcon, DataTable, EditIcon, FormModal, IconButton, LoadingState, PageHeader, SaveIcon, SectionCard, TimeAgo } from '../../components/ui'
import { roleOptions } from '../../config/app'
import { useApiAction } from '../../utils/notify'

/** Display names of the setting categories. */
const categoryLabels: Record<string, string> = {
  company: 'Business details', display: 'Display', estimate: 'Estimates', takeoff: 'Take-off allowances', labor: 'Labor productivity',
  design: 'Home designer', density: 'Material densities', concrete: 'Concrete', pavers: 'Pavers',
}
/** Display names of the pick lists. */
const lookupTypeLabels: Record<string, string> = {
  project_status: 'Job statuses', estimate_status: 'Estimate statuses', bond_pattern: 'Bond patterns', paver_pattern: 'Paver patterns (value = waste %)',
  opening_type: 'Opening types', wall_kind: 'Wall kinds', concrete_shape: 'Concrete shapes',
}
/** Tag colours offered for status pick lists. */
const tagColors = ['default', 'blue', 'green', 'gold', 'cyan', 'red', 'orange', 'purple']

/** Business settings, grouped by category, saved together. */
function GeneralSettings() {
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const { data: settings, isLoading } = useQuery({ queryKey: queryKeys.settings, queryFn: () => getData<Setting[]>('/settings') })
  const [values, setValues] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  // Start the editor from the stored values.
  useEffect(() => { if (settings) setValues(Object.fromEntries(settings.map((setting) => [setting.setting_key, setting.setting_value ?? '']))) }, [settings])
  const groups = useMemo(() => {
    const byCategory = new Map<string, Setting[]>()
    ;(settings ?? []).forEach((setting) => byCategory.set(setting.category, [...(byCategory.get(setting.category) ?? []), setting]))
    return [...byCategory.entries()]
  }, [settings])
  const changed = (settings ?? []).filter((setting) => (setting.setting_value ?? '') !== values[setting.setting_key])

  /** Saves only the changed settings. */
  const onSave = async () => {
    setSaving(true)
    const result = await runAction(() => putData<{ updated: number }>('/settings', { values: Object.fromEntries(changed.map((setting) => [setting.setting_key, values[setting.setting_key]])) }),
                                   (response) => `${response.updated} settings saved`)
    setSaving(false)
    if (result) { queryClient.invalidateQueries({ queryKey: queryKeys.settings }); queryClient.invalidateQueries({ queryKey: queryKeys.meta }) }
  }

  /** Input matching the setting's data type. */
  const inputFor = (setting: Setting) => {
    const value = values[setting.setting_key] ?? ''
    const set = (next: string) => setValues((all) => ({ ...all, [setting.setting_key]: next }))
    if (setting.data_type === 'number') return <InputNumber className="num !w-full" value={value === '' ? null : Number(value)} onChange={(next) => set(next == null ? '' : String(next))} />
    if (setting.data_type === 'boolean') return <Switch checked={value === 'true' || value === '1'} onChange={(next) => set(next ? 'true' : 'false')} />
    if (setting.data_type === 'select') return <Select value={value} onChange={set} options={(setting.options ?? '').split(',').map((option) => ({ value: option.trim(), label: option.trim() }))} />
    return value.length > 60 ? <Input.TextArea rows={2} value={value} onChange={(event) => set(event.target.value)} /> : <Input value={value} onChange={(event) => set(event.target.value)} />
  }

  if (isLoading) return <LoadingState />
  return (
    <div className="flex flex-col gap-3">
      {groups.map(([category, entries]) => (
        <SectionCard key={category} title={categoryLabels[category] ?? category}>
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-2 xl:grid-cols-3">
            {entries.map((setting) => (
              <div key={setting.setting_key} className="flex min-w-0 flex-col gap-1">
                <span className="text-[13px] font-semibold opacity-75">{setting.label}</span>
                {inputFor(setting)}
                {setting.description && <span className="text-xs opacity-55">{setting.description}</span>}
              </div>
            ))}
          </div>
        </SectionCard>
      ))}
      <div><Button type="primary" icon={<SaveIcon />} loading={saving} disabled={!changed.length} onClick={onSave}>Save {changed.length || ''} changes</Button></div>
    </div>
  )
}

/** Pick lists: one table per lookup type, with add / edit. */
function PickLists() {
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const [form] = Form.useForm<Partial<Lookup>>()
  const [editing, setEditing] = useState<Partial<Lookup> | null>(null)
  const [saving, setSaving] = useState(false)
  const { data: lookups, isLoading } = useQuery({ queryKey: queryKeys.lookups, queryFn: () => getData<Lookup[]>('/lookups') })
  const types = [...new Set((lookups ?? []).map((lookup) => lookup.lookup_type))]

  /** Opens the dialog for a new or existing entry. */
  const openEditor = (entry: Partial<Lookup>) => { setEditing(entry); form.setFieldsValue({ is_active: true, sort_order: 100, ...entry }) }

  /** Saves the entry (POST new, PUT existing). */
  const onSave = async () => {
    const values = await form.validateFields().catch(() => null)
    if (!values || !editing) return
    const body = { ...editing, ...values }
    setSaving(true)
    const saved = await runAction(() => (editing.id ? putData(`/lookups/${editing.id}`, body) : postData('/lookups', body)), 'Pick list saved')
    setSaving(false)
    if (!saved) return
    setEditing(null)
    queryClient.invalidateQueries({ queryKey: queryKeys.lookups }); queryClient.invalidateQueries({ queryKey: queryKeys.meta })
  }

  if (isLoading) return <LoadingState />
  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
      {types.map((lookupType) => (
        <SectionCard key={lookupType} title={lookupTypeLabels[lookupType] ?? lookupType}
                     extra={<Button size="small" icon={<AddIcon />} onClick={() => openEditor({ lookup_type: lookupType })}>Add</Button>}>
          <DataTable<Lookup> rowKey="id" dataSource={(lookups ?? []).filter((lookup) => lookup.lookup_type === lookupType)}
            rowClassName={(lookup) => (lookup.is_active ? '' : 'opacity-50')}
            columns={[
              { title: 'Name', dataIndex: 'name', render: (name: string, lookup) => (lookup.color ? <Tag color={lookup.color}>{name}</Tag> : name) },
              { title: 'Code', dataIndex: 'code', width: 120, render: (code: string) => <span className="num text-xs">{code}</span> },
              { title: 'Value', dataIndex: 'value_number', width: 70, align: 'right' },
              { title: 'Order', dataIndex: 'sort_order', width: 70, align: 'right' },
              { title: 'Active', dataIndex: 'is_active', width: 70, render: (active: boolean) => (active ? 'Yes' : 'No') },
              { key: 'edit', width: 44, render: (_, lookup) => <IconButton tooltip="Edit" icon={<EditIcon />} onClick={() => openEditor(lookup)} /> },
            ]} />
        </SectionCard>
      ))}
      <FormModal open={!!editing} form={form} title={editing?.id ? 'Edit entry' : 'New entry'} okText="Save" onOk={onSave} confirmLoading={saving} onCancel={() => setEditing(null)}>
        <Form.Item name="name" label="Name" rules={[{ required: true }]}><Input /></Form.Item>
        <Form.Item name="code" label="Code" rules={[{ required: true, pattern: /^[a-z0-9_-]+$/, message: 'Lower-case letters, digits, - and _' }]}>
          <Input disabled={!!editing?.id} className="num" />
        </Form.Item>
        <div className="grid grid-cols-3 gap-3">
          <Form.Item name="value_number" label="Value"><InputNumber className="!w-full" /></Form.Item>
          <Form.Item name="sort_order" label="Order"><InputNumber className="!w-full" /></Form.Item>
          <Form.Item name="is_active" label="Active" valuePropName="checked"><Switch /></Form.Item>
        </div>
        <Form.Item name="color" label="Tag colour">
          <Select allowClear options={tagColors.map((color) => ({ value: color, label: <Tag color={color}>{color}</Tag> }))} />
        </Form.Item>
      </FormModal>
    </div>
  )
}

/** User accounts: list, add, edit (role, active, password reset). */
function Users() {
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const [form] = Form.useForm()
  const [editing, setEditing] = useState<Partial<User> | null>(null)
  const [saving, setSaving] = useState(false)
  const { data: users, isLoading } = useQuery({ queryKey: queryKeys.users, queryFn: () => getData<User[]>('/users') })

  /** Opens the dialog for a new or existing user. */
  const openEditor = (user: Partial<User>) => { setEditing(user); form.setFieldsValue({ role: 'estimator', is_active: true, ...user, password: undefined }) }

  /** Saves the user (POST new, PUT existing; blank password keeps the current one). */
  const onSave = async () => {
    const values = await form.validateFields().catch(() => null)
    if (!values || !editing) return
    setSaving(true)
    const saved = await runAction(() => (editing.id ? putData(`/users/${editing.id}`, values) : postData('/users', values)), 'User saved')
    setSaving(false)
    if (!saved) return
    setEditing(null)
    queryClient.invalidateQueries({ queryKey: queryKeys.users })
  }

  if (isLoading) return <LoadingState />
  return (
    <SectionCard extra={<Button size="small" type="primary" icon={<AddIcon />} onClick={() => openEditor({})}>Add user</Button>}>
      <DataTable<User> rowKey="id" dataSource={users} rowClassName={(user) => (user.is_active === false ? 'opacity-50' : '')}
        columns={[
          { title: 'Name', dataIndex: 'full_name' },
          { title: 'E-mail', dataIndex: 'email' },
          { title: 'Role', dataIndex: 'role', width: 110, render: (role: string) => <Tag>{role}</Tag> },
          { title: 'Active', dataIndex: 'is_active', width: 80, render: (active: boolean) => (active ? 'Yes' : 'No') },
          { title: 'Last sign-in', dataIndex: 'last_login_at', width: 140, render: (value: string | null) => (value ? <TimeAgo value={value} /> : 'Never') },
          { key: 'edit', width: 44, render: (_, user) => <IconButton tooltip="Edit" icon={<EditIcon />} onClick={() => openEditor(user)} /> },
        ]} />
      <FormModal open={!!editing} form={form} title={editing?.id ? 'Edit user' : 'Add user'} okText="Save" onOk={onSave} confirmLoading={saving} onCancel={() => setEditing(null)}>
        <Form.Item name="full_name" label="Full name" rules={[{ required: true }]}><Input /></Form.Item>
        <Form.Item name="email" label="E-mail" rules={[{ required: true, type: 'email' }]}><Input /></Form.Item>
        <div className="grid grid-cols-2 gap-3">
          <Form.Item name="role" label="Role"><Select options={roleOptions.map((role) => ({ value: role, label: role }))} /></Form.Item>
          <Form.Item name="is_active" label="Active" valuePropName="checked"><Switch /></Form.Item>
        </div>
        <Form.Item name="password" label={editing?.id ? 'New password (leave blank to keep)' : 'Password'}
                   rules={[{ required: !editing?.id, message: 'Set a password' }, { min: 8, message: 'At least 8 characters' }]}>
          <Input.Password autoComplete="new-password" />
        </Form.Item>
      </FormModal>
    </SectionCard>
  )
}

/** Settings screen with tabs. */
export default function SettingsPage() {
  const { tab = 'general' } = useParams()
  const navigate = useNavigate()
  const { can } = useAuth()
  const tabs = [
    { key: 'general', label: 'General', children: <GeneralSettings /> },
    { key: 'pick-lists', label: 'Pick lists', children: <PickLists /> },
    ...(can('users:write') ? [{ key: 'users', label: 'Users', children: <Users /> }] : []),
  ]
  return (
    <div className="page">
      <PageHeader title="Settings" />
      <Tabs activeKey={tabs.some((entry) => entry.key === tab) ? tab : 'general'} onChange={(key) => navigate(`/settings/${key}`)} destroyOnHidden items={tabs} />
    </div>
  )
}
