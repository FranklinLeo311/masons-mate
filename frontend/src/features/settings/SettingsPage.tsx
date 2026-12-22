/**
 * Settings (route /settings/:tab): Region & units (one-click presets such as India · Tamil Nadu, with a live preview of
 * money, dates and measurements), the other business settings grouped by category with a search box, the pick lists
 * (statuses, worker roles, cost split, payment stages...), and user accounts. Bricks, blocks and prices live on the
 * Bricks & Prices screen. Select options are stored as "value|Label" so the screen shows friendly names.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Form, Input, InputNumber, Popconfirm, Select, Switch, Tabs, Tag } from 'antd'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { getData, postData, putData } from '../../api/client'
import { queryKeys } from '../../api/hooks'
import type { Lookup, Setting, User } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { AddIcon, DataTable, DoneIcon, EditIcon, FormModal, IconButton, LoadingState, PageHeader, RegionIcon, RevealItem, RevealList, SaveIcon, SearchInput, SectionCard, TimeAgo } from '../../components/ui'
import { feetInchesText } from '../../utils/units'
import { roleOptions } from '../../config/app'
import { useApiAction } from '../../utils/notify'

/** Display names of the setting categories. */
const categoryLabels: Record<string, string> = {
  region: 'Region', units: 'Units of measure', company: 'Business details', display: 'Display', estimate: 'Estimates & GST',
  takeoff: 'Take-off allowances', labor: 'Labour productivity', labour: 'Labour register & wages', design: 'Home designer',
  density: 'Material densities', concrete: 'Concrete', plaster: 'Plaster', finish: 'Tiles & paint', costing: 'House cost (per sq ft)', pavers: 'Pavers',
}
/** Category order on the General tab (region and units have their own tab). */
const categoryOrder = ['company', 'estimate', 'costing', 'labour', 'takeoff', 'labor', 'concrete', 'plaster', 'finish', 'design', 'pavers', 'density', 'display']
const REGION_CATEGORIES = ['region', 'units']
/** Display names of the pick lists. */
const lookupTypeLabels: Record<string, string> = {
  project_status: 'Job statuses', estimate_status: 'Estimate statuses', bond_pattern: 'Bond patterns', paver_pattern: 'Paver patterns (value = waste %)',
  opening_type: 'Opening types', wall_kind: 'Wall kinds', concrete_shape: 'Concrete shapes', worker_role: 'Worker roles',
  cost_split: 'House cost split (value = % of materials)', payment_stage: 'Payment stages (value = % of cost)',
  roof_type: 'Roof types', roof_covering: 'Roof coverings',
}
/** Tag colours offered for status pick lists. */
const tagColors = ['default', 'blue', 'green', 'gold', 'cyan', 'red', 'orange', 'purple']

/** "value|Label" options -> select options. */
const optionsOf = (setting: Setting) => (setting.options ?? '').split(',').filter((option) => option.trim())
  .map((option) => { const [value, label] = option.split('|'); return { value: value.trim(), label: (label ?? value).trim() } })

/** One-click region set-ups: the settings each one writes. */
const regionPresets: { key: string; title: string; subtitle: string; flag: string; values: Record<string, string> }[] = [
  { key: 'india-tn', title: 'India · Tamil Nadu', subtitle: '₹ · lakh/crore · ft & in · cft · GST 18% · 1:6 mortar', flag: '🇮🇳',
    values: { 'region.country': 'India', 'region.state': 'Tamil Nadu', 'region.timezone': 'Asia/Kolkata', 'region.locale': 'en-IN', 'region.currency_code': 'INR',
              'region.date_format': 'DD-MM-YYYY', 'region.practice': 'india', 'region.catalog_region': 'India', 'display.default_units': 'imperial',
              'units.short_length': 'in', 'units.volume': 'cft', 'units.bulk_lot': 'unit', 'units.mass': 'kg', 'units.temperature': 'C',
              'estimate.currency': '₹', 'estimate.tax_label': 'GST', 'estimate.tax_pct': '18', 'takeoff.mortar_type': '1:6',
              'takeoff.default_unit': 'tn-chamber', 'labour.pay_day': 'Saturday' } },
  { key: 'us', title: 'United States', subtitle: '$ · ft & in · cu yd · °F · sales tax · Type S mortar', flag: '🇺🇸',
    values: { 'region.country': 'United States', 'region.state': '', 'region.city': '', 'region.timezone': 'America/Chicago', 'region.locale': 'en-US',
              'region.currency_code': 'USD', 'region.date_format': 'MM/DD/YYYY', 'region.practice': 'us', 'region.catalog_region': 'US',
              'display.default_units': 'imperial', 'units.short_length': 'in', 'units.volume': 'yd3', 'units.bulk_lot': 'none', 'units.mass': 'lb',
              'units.temperature': 'F', 'estimate.currency': '$', 'estimate.tax_label': 'Sales tax', 'estimate.tax_pct': '0',
              'takeoff.mortar_type': 'S', 'takeoff.default_unit': 'modular', 'labour.pay_day': 'Friday' } },
  { key: 'metric', title: 'Metric (Gulf / UK / EU)', subtitle: 'metres · m³ · kg · °C · VAT · cement : sand mortar', flag: '🌍',
    values: { 'region.locale': 'en-GB', 'region.date_format': 'DD/MM/YYYY', 'region.practice': 'india', 'region.catalog_region': 'All',
              'display.default_units': 'metric', 'units.short_length': 'mm', 'units.volume': 'm3', 'units.bulk_lot': 'none', 'units.mass': 'kg',
              'units.temperature': 'C', 'estimate.tax_label': 'VAT', 'takeoff.mortar_type': '1:6' } },
]

/** How money, dates and sizes will look with the values being edited. */
function RegionPreview({ values }: { values: Record<string, string> }) {
  const locale = values['region.locale'] || 'en-IN'
  const currency = values['estimate.currency'] || '₹'
  const date = (values['region.date_format'] || 'DD-MM-YYYY').replace('DD', '26').replace('MM', '11').replace('YYYY', '2026')
  const feet = values['display.default_units'] !== 'metric'
  const volume = !feet ? '2.83 m³' : values['units.volume'] === 'yd3' ? '3.70 cu yd' : '100 cft'
  const lot = feet && values['units.bulk_lot'] && values['units.bulk_lot'] !== 'none' ? ` · 1 ${values['units.bulk_lot']}` : ''
  const rows = [
    ['Money', `${currency}${(1234567.5).toLocaleString(locale, { minimumFractionDigits: 2 })}`],
    ['Date', date],
    ['Wall', feet ? `${feetInchesText(3810)} × ${feetInchesText(3048)}` : '3.81 m × 3.05 m'],
    ['Brick', feet && values['units.short_length'] !== 'mm' ? '9" × 4" × 3"' : '230 × 100 × 75 mm'],
    ['Sand', `${volume}${lot}`],
    ['Steel', values['units.mass'] === 'lb' && feet ? '235 lb' : '106.7 kg'],
    ['Weather', values['units.temperature'] === 'F' && feet ? '95°F' : '35°C'],
    ['Tax', `${values['estimate.tax_label'] || 'Tax'} ${values['estimate.tax_pct'] || 0}%`],
  ]
  return (
    <SectionCard title="Preview">
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        {rows.map(([label, value]) => (
          <div key={label}>
            <div className="figure-label">{label}</div>
            <AnimatePresence mode="wait">
              <motion.div key={value} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}
                          className="num text-[15px] font-semibold">{value}</motion.div>
            </AnimatePresence>
          </div>
        ))}
      </div>
    </SectionCard>
  )
}

/** Business settings, grouped by category, saved together. `categories` picks the groups; `region` adds presets + preview. */
function GeneralSettings({ categories, region = false }: { categories: string[]; region?: boolean }) {
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const { data: settings, isLoading } = useQuery({ queryKey: queryKeys.settings, queryFn: () => getData<Setting[]>('/settings') })
  const [values, setValues] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const [savedFlash, setSavedFlash] = useState(false)

  // Start the editor from the stored values.
  useEffect(() => { if (settings) setValues(Object.fromEntries(settings.map((setting) => [setting.setting_key, setting.setting_value ?? '']))) }, [settings])
  const groups = useMemo(() => {
    const byCategory = new Map<string, Setting[]>()
    const needle = search.trim().toLowerCase()
    ;(settings ?? []).filter((setting) => categories.includes(setting.category))
      .filter((setting) => !needle || `${setting.label} ${setting.description ?? ''} ${categoryLabels[setting.category] ?? ''}`.toLowerCase().includes(needle))
      .forEach((setting) => byCategory.set(setting.category, [...(byCategory.get(setting.category) ?? []), setting]))
    return [...byCategory.entries()].sort(([first], [second]) => categories.indexOf(first) - categories.indexOf(second))
  }, [settings, categories, search])
  const changed = (settings ?? []).filter((setting) => (setting.setting_value ?? '') !== (values[setting.setting_key] ?? (setting.setting_value ?? '')))

  /** Saves only the changed settings. */
  const onSave = async () => {
    setSaving(true)
    const result = await runAction(() => putData<{ updated: number }>('/settings', { values: Object.fromEntries(changed.map((setting) => [setting.setting_key, values[setting.setting_key]])) }),
                                   (response) => `${response.updated} settings saved`)
    setSaving(false)
    if (result) {
      queryClient.invalidateQueries({ queryKey: queryKeys.settings }); queryClient.invalidateQueries({ queryKey: queryKeys.meta })
      setSavedFlash(true); setTimeout(() => setSavedFlash(false), 1600)
    }
  }

  /** Puts a preset's values into the editor (saved with the Save button). */
  const applyPreset = (preset: typeof regionPresets[number]) => {
    const known = new Set((settings ?? []).map((setting) => setting.setting_key))
    setValues((all) => ({ ...all, ...Object.fromEntries(Object.entries(preset.values).filter(([key]) => known.has(key))) }))
  }
  const activePreset = regionPresets.find((preset) => Object.entries(preset.values).every(([key, value]) => (values[key] ?? value) === value))

  /** Input matching the setting's data type. */
  const inputFor = (setting: Setting) => {
    const value = values[setting.setting_key] ?? ''
    const set = (next: string) => setValues((all) => ({ ...all, [setting.setting_key]: next }))
    if (setting.data_type === 'number') return <InputNumber className="num !w-full" value={value === '' ? null : Number(value)} onChange={(next) => set(next == null ? '' : String(next))} />
    if (setting.data_type === 'boolean') return <Switch checked={value === 'true' || value === '1'} onChange={(next) => set(next ? 'true' : 'false')} />
    if (setting.data_type === 'select') return <Select value={value} onChange={set} options={optionsOf(setting)} />
    return value.length > 60 ? <Input.TextArea rows={2} value={value} onChange={(event) => set(event.target.value)} /> : <Input value={value} onChange={(event) => set(event.target.value)} />
  }

  const saveBar = (
    <div className="sticky bottom-0 z-10 -mx-1 flex items-center gap-3 rounded-md bg-[var(--ant-color-bg-container)] px-1 py-2">
      <Button type="primary" icon={<SaveIcon />} loading={saving} disabled={!changed.length} onClick={onSave}>Save {changed.length || ''} changes</Button>
      {changed.length > 0 && <Button onClick={() => settings && setValues(Object.fromEntries(settings.map((setting) => [setting.setting_key, setting.setting_value ?? ''])))}>Discard</Button>}
      <AnimatePresence>
        {savedFlash && <motion.span initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="flex items-center gap-1 text-sm font-semibold text-emerald-700">
          <DoneIcon /> Saved</motion.span>}
      </AnimatePresence>
    </div>
  )

  if (isLoading) return <LoadingState />
  return (
    <div className="flex flex-col gap-3">
      {region && (
        <>
          <SectionCard title={<span className="flex items-center gap-2"><RegionIcon /> Start from a region</span>}>
            <RevealList className="grid grid-cols-1 gap-2 md:grid-cols-3">
              {regionPresets.map((preset) => {
                const selected = activePreset?.key === preset.key
                return (
                  <RevealItem key={preset.key}>
                    <Popconfirm title={`Use ${preset.title} defaults?`} description="Fills in currency, units, tax and building practice (prices are not changed). Review, then Save." okText="Fill in"
                                onConfirm={() => applyPreset(preset)}>
                      <motion.button type="button" whileHover={{ y: -2 }} whileTap={{ scale: 0.98 }} aria-pressed={selected}
                                     className={`w-full cursor-pointer rounded-lg border p-3 text-left transition-colors ${selected ? 'border-brick bg-brick/10' : 'border-black/10 bg-transparent'}`}>
                        <div className="flex items-center gap-2"><span className="text-2xl" aria-hidden="true">{preset.flag}</span>
                          <span className="font-semibold">{preset.title}</span>{selected && <Tag color="green" className="!ml-auto">In use</Tag>}</div>
                        <div className="mt-1 text-xs opacity-65">{preset.subtitle}</div>
                      </motion.button>
                    </Popconfirm>
                  </RevealItem>
                )
              })}
            </RevealList>
          </SectionCard>
          <RegionPreview values={values} />
        </>
      )}
      {!region && <SearchInput placeholder="Search settings (e.g. GST, wage, cement)" value={search} onChange={(event) => setSearch(event.target.value)} className="max-w-sm" />}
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
      {!groups.length && <div className="text-sm opacity-60">No setting matches "{search}".</div>}
      {saveBar}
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
  const { tab = 'region' } = useParams()
  const navigate = useNavigate()
  const { can } = useAuth()
  const tabs = [
    { key: 'region', label: 'Region & units', children: <GeneralSettings region categories={REGION_CATEGORIES} /> },
    { key: 'general', label: 'Business & rates', children: <GeneralSettings categories={categoryOrder} /> },
    { key: 'pick-lists', label: 'Pick lists', children: <PickLists /> },
    ...(can('users:write') ? [{ key: 'users', label: 'Users', children: <Users /> }] : []),
  ]
  return (
    <div className="page">
      <PageHeader title="Settings" />
      <Tabs activeKey={tabs.some((entry) => entry.key === tab) ? tab : 'region'} onChange={(key) => navigate(`/settings/${key}`)} destroyOnHidden items={tabs} />
    </div>
  )
}
