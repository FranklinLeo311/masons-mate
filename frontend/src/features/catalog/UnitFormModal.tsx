/**
 * Add / edit a brick, block or paver size, with a live orbitable 3D preview of the unit and a small panel of it
 * beside the form. Built-in units keep their code; everything else (name, size, colour, price) can be changed.
 */
import { ColorPicker, Form, Input, InputNumber, Select, Switch } from 'antd'
import { lazy, Suspense } from 'react'
import type { UnitCategory, UnitType } from '../../api/types'
import { FormModal, LengthInput, LoadingState, SecondaryText, useUnits } from '../../components/ui'
import { useApiAction } from '../../utils/notify'
import { useCatalogWrites, type UnitTypeIn } from './catalogApi'

const UnitPreview3D = lazy(() => import('../../components/three/UnitPreview3D'))

/** Starting values of a brand-new unit (a US modular brick). */
const NEW_UNIT: Partial<UnitType> = {
  category: 'brick', region: 'Custom', length_mm: 193.7, height_mm: 57.2, depth_mm: 92.1, joint_mm: 9.5, core_void_pct: 0,
  color_hex: '#a9472e', price_each: 0.75, is_active: true, sort_order: 500,
}
const REGION_OPTIONS = ['US', 'UK/EU', 'India', 'Custom'].map((region) => ({ value: region, label: region }))
const CATEGORY_OPTIONS: { value: UnitCategory; label: string }[] = [{ value: 'brick', label: 'Brick' }, { value: 'block', label: 'Block' }, { value: 'paver', label: 'Paver / slab' }]

interface UnitFormModalProps {
  open: boolean
  /** Unit to edit (with an id), a copy to start from (without id), or undefined for a new unit. */
  unit?: Partial<UnitType>
  onClose: () => void
}

/** The unit form with preview. */
export default function UnitFormModal({ open, unit, onClose }: UnitFormModalProps) {
  const [form] = Form.useForm()
  const units = useUnits()
  const runAction = useApiAction()
  const { saveUnit } = useCatalogWrites()
  const editing = unit?.id != null
  const isSystem = !!unit?.is_system
  const initialValues = { ...NEW_UNIT, ...unit }

  // live values for the preview
  const category = (Form.useWatch('category', form) ?? initialValues.category) as UnitCategory
  const lengthMm = Form.useWatch('length_mm', form) ?? initialValues.length_mm
  const heightMm = Form.useWatch('height_mm', form) ?? initialValues.height_mm
  const depthMm = Form.useWatch('depth_mm', form) ?? initialValues.depth_mm
  const jointMm = Form.useWatch('joint_mm', form) ?? initialValues.joint_mm
  const color = Form.useWatch('color_hex', form) ?? initialValues.color_hex
  const isPaver = category === 'paver'

  /** Validates and saves the unit. */
  const onSave = async () => {
    const values = await form.validateFields().catch(() => null)
    if (!values) return
    const body: UnitTypeIn = { ...values, code: editing ? unit?.code : values.code || null, weight_kg: values.weight_kg ?? null, units_per_day: values.units_per_day ?? null, region: values.region ?? null }
    const saved = await runAction(() => saveUnit(body, editing ? unit!.id : undefined), (result) => `${result.name} saved`)
    if (saved) onClose()
  }

  /** Length form item in short units (in / mm). */
  const lengthItem = (name: string, label: string, required = true) => (
    <Form.Item name={name} label={label} rules={required ? [{ required: true, message: 'Enter a size' }, { type: 'number', min: 1, message: 'Must be more than 0' }] : []}>
      <LengthInput scale="short" />
    </Form.Item>
  )

  return (
    <FormModal open={open} form={form} initialValues={initialValues} onCancel={onClose} onOk={onSave} okText="Save unit" width={920}
               title={editing ? `Edit ${unit?.name}` : 'Add your own brick, block or paver'}>
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="grid grid-cols-2 gap-x-3">
            <Form.Item name="name" label="Name" rules={[{ required: true }]} className="col-span-2"><Input placeholder="e.g. Local wire-cut red" /></Form.Item>
            <Form.Item name="category" label="Type"><Select options={CATEGORY_OPTIONS} disabled={isSystem} /></Form.Item>
            <Form.Item name="region" label="Region"><Select options={REGION_OPTIONS} allowClear /></Form.Item>
            {lengthItem('length_mm', 'Length')}
            {lengthItem('height_mm', isPaver ? 'Width' : 'Height')}
            {lengthItem('depth_mm', isPaver ? 'Thickness' : 'Bed depth')}
            <Form.Item name="joint_mm" label={isPaver ? 'Joint gap' : 'Mortar joint'} rules={[{ required: true }]}><LengthInput scale="short" /></Form.Item>
            {category === 'block' && <Form.Item name="core_void_pct" label="Hollow cores %" tooltip="Share of the block volume that is open cores (for grout fill)"><InputNumber min={0} max={80} className="!w-full" /></Form.Item>}
            <Form.Item name="weight_kg" label="Weight (kg)"><InputNumber min={0} step={0.1} className="!w-full" /></Form.Item>
            <Form.Item name="color_hex" label="Colour in 3D" getValueFromEvent={(value) => (typeof value === 'string' ? value : value.toHexString())}>
              <ColorPicker showText disabledAlpha presets={[{ label: 'Common', colors: ['#a9472e', '#8f3f2b', '#b5643f', '#c98b5c', '#d8c3a5', '#6b6e70', '#9a9e9b', '#c2bcae'] }]} />
            </Form.Item>
            <Form.Item name="price_each" label="Price each" rules={[{ required: true }]}><InputNumber min={0} step={0.05} className="!w-full" /></Form.Item>
            <Form.Item name="units_per_day" label={isPaver ? 'Laid per day' : 'Units per mason-day'} tooltip="Leave empty to use the default from Settings"><InputNumber min={1} className="!w-full" /></Form.Item>
            <Form.Item name="is_active" label="Active" valuePropName="checked"><Switch /></Form.Item>
            {!editing && <Form.Item name="code" label="Code (optional)" tooltip="Generated from the name when left empty"><Input placeholder="auto" /></Form.Item>}
          </div>
          {isSystem && <SecondaryText small>Built-in unit: code {unit?.code} stays the same; size, colour and price can be changed.</SecondaryText>}
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Suspense fallback={<LoadingState />}>
            <UnitPreview3D unit={{ length_mm: Number(lengthMm), height_mm: Number(heightMm), depth_mm: Number(depthMm), joint_mm: Number(jointMm ?? 0) }} color={String(color)} category={category} height={330} />
          </Suspense>
          <SecondaryText small>
            {units.length(Number(lengthMm), 'short')} × {units.length(Number(heightMm), 'short')} × {units.length(Number(depthMm), 'short')}, {units.length(Number(jointMm ?? 0), 'short')} joint
            {lengthMm && heightMm && !isPaver ? ` · ${(1e6 / ((Number(lengthMm) + Number(jointMm ?? 0)) * (Number(heightMm) + Number(jointMm ?? 0)))).toFixed(1)} per m²` : ''}
            {' '}· drag to turn it around
          </SecondaryText>
        </div>
      </div>
    </FormModal>
  )
}
