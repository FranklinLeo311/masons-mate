/**
 * Price book: every material and labour item with its pricing unit. Prices can be typed straight into the table
 * (saved when the box loses focus or on Enter); the edit dialog changes everything else, and new items can be added.
 */
import { Button, Form, Input, InputNumber, Select, Switch, Tag } from 'antd'
import { useMemo, useState } from 'react'
import { useSetting } from '../../api/hooks'
import type { Material } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { AddIcon, DataTable, EditIcon, FormModal, IconButton, SearchInput, SectionCard } from '../../components/ui'
import { useApiAction } from '../../utils/notify'
import { unitCodeLabels } from '../../utils/units'
import { materialBody, useCatalogMaterials, useCatalogWrites } from './catalogApi'

const CATEGORY_COLORS: Record<string, string> = { mortar: 'volcano', concrete: 'default', steel: 'geekblue', aggregate: 'gold', accessory: 'cyan', paving: 'green', labor: 'purple', finish: 'magenta', roofing: 'orange' }
const UNIT_OPTIONS = Object.entries(unitCodeLabels).map(([value, label]) => ({ value, label }))
const CATEGORY_OPTIONS = Object.keys(CATEGORY_COLORS).map((category) => ({ value: category, label: category }))

/** Price cell that saves on blur / Enter when the value changed. */
function PriceCell({ material, currency, disabled, onSave }: { material: Material; currency: string; disabled: boolean; onSave: (price: number) => void }) {
  const [draft, setDraft] = useState<number | null>(material.price)
  /** Saves the typed price if it differs. */
  const commit = () => { if (draft != null && draft !== material.price) onSave(draft) }
  return <InputNumber size="small" min={0} step={0.25} value={draft} disabled={disabled} prefix={currency} className="num !w-[120px]"
                      onChange={setDraft} onBlur={commit} onPressEnter={commit} />
}

/** Price book tab of the catalog. */
export default function PriceBookTab() {
  const { can } = useAuth()
  const canWrite = can('catalog:write')
  const currency = String(useSetting('estimate.currency', '$'))
  const runAction = useApiAction()
  const { data: materials, isLoading } = useCatalogMaterials()
  const { saveMaterial } = useCatalogWrites()
  const [form] = Form.useForm()
  const [editing, setEditing] = useState<Material | null | undefined>(undefined)
  const [search, setSearch] = useState('')

  /** Saves one changed field of a row. */
  const saveField = (material: Material, changes: Partial<Material>) =>
    runAction(() => saveMaterial({ ...materialBody(material), ...changes }, material.id), `${material.name} updated`)

  /** Saves the edit / add dialog. */
  const onSaveDialog = async () => {
    const values = await form.validateFields().catch(() => null)
    if (!values) return
    const saved = await runAction(() => saveMaterial({ sort_order: 500, bag_kg: null, piece_mm: null, ...values }, editing?.id), (result) => `${result.name} saved`)
    if (saved) setEditing(undefined)
  }

  const columns = useMemo(() => [
    { title: 'Item', dataIndex: 'name', render: (name: string, material: Material) => <span className={material.is_active ? 'font-semibold' : 'line-through opacity-50'}>{name}</span> },
    { title: 'Group', dataIndex: 'category', width: 110, render: (category: string) => <Tag color={CATEGORY_COLORS[category] ?? 'default'} className="!m-0">{category}</Tag> },
    { title: 'Price', dataIndex: 'price', width: 140, render: (_: number, material: Material) => (
      <PriceCell key={`${material.id}-${material.price}`} material={material} currency={currency} disabled={!canWrite} onSave={(price) => saveField(material, { price })} />
    ) },
    { title: 'Per', dataIndex: 'unit_code', width: 80, render: (code: string) => unitCodeLabels[code] ?? code },
    { title: 'Bag', dataIndex: 'bag_kg', width: 80, align: 'right' as const, render: (kg: number | null) => <span className="num text-xs">{kg ? `${kg} kg` : '—'}</span> },
    { title: 'Piece', dataIndex: 'piece_mm', width: 90, align: 'right' as const, render: (mm: number | null) => <span className="num text-xs">{mm ? `${(mm / 1000).toFixed(2)} m` : '—'}</span> },
    { title: 'Active', dataIndex: 'is_active', width: 70, render: (active: boolean, material: Material) => <Switch size="small" checked={active} disabled={!canWrite} onChange={(checked) => saveField(material, { is_active: checked })} /> },
    ...(canWrite ? [{ title: '', key: 'edit', width: 44, render: (_: unknown, material: Material) => <IconButton tooltip="Edit" type="text" icon={<EditIcon />} onClick={() => setEditing(material)} /> }] : []),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [canWrite, currency])

  const rows = (materials ?? []).filter((material) => !search || material.name.toLowerCase().includes(search.toLowerCase()))
  return (
    <SectionCard>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput placeholder="Search items" className="max-w-xs" onChange={(event) => setSearch(event.target.value)} />
        <span className="text-sm opacity-60">Take-offs convert quantities into each item's pricing unit.</span>
        {canWrite && <Button icon={<AddIcon />} className="ml-auto" onClick={() => setEditing(null)}>Add item</Button>}
      </div>
      <DataTable<Material> rowKey="id" loading={isLoading} dataSource={rows} columns={columns} striped />
      {editing !== undefined && (
        <FormModal open form={form} initialValues={editing ?? { category: 'accessory', unit_code: 'ea', price: 0, is_active: true }} onCancel={() => setEditing(undefined)}
                   onOk={onSaveDialog} title={editing ? `Edit ${editing.name}` : 'Add price-book item'} okText="Save">
          <Form.Item name="code" label="Code" rules={[{ required: true, pattern: /^[a-z0-9_]+$/, message: 'Lower-case letters, digits and _' }]}><Input disabled={!!editing} /></Form.Item>
          <Form.Item name="name" label="Name" rules={[{ required: true }]}><Input /></Form.Item>
          <div className="grid grid-cols-2 gap-x-3">
            <Form.Item name="category" label="Group"><Select options={CATEGORY_OPTIONS} /></Form.Item>
            <Form.Item name="unit_code" label="Priced per"><Select options={UNIT_OPTIONS} /></Form.Item>
            <Form.Item name="price" label="Price" rules={[{ required: true }]}><InputNumber min={0} prefix={currency} className="!w-full" /></Form.Item>
            <Form.Item name="bag_kg" label="Bag weight (kg)" tooltip="For bagged products; used for bag yields"><InputNumber min={0} className="!w-full" /></Form.Item>
            <Form.Item name="piece_mm" label="Piece length (mm)" tooltip="For items sold by the piece, such as rebar or ladder wire"><InputNumber min={0} className="!w-full" /></Form.Item>
            <Form.Item name="is_active" label="Active" valuePropName="checked"><Switch /></Form.Item>
          </div>
        </FormModal>
      )}
    </SectionCard>
  )
}
