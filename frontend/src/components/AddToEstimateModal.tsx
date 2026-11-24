/**
 * "Add to estimate" dialog shared by the calculators and the home designer: shows the take-off lines with their
 * price-book prices, then appends them to an existing estimate or a new one, and offers to open it.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, Input, Modal, Radio, Select } from 'antd'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getData, postData } from '../api/client'
import { queryKeys } from '../api/hooks'
import type { EstimateDetail, EstimateItem, EstimateRow, Paged } from '../api/types'
import { useApiAction } from '../utils/notify'
import { fmtMoney } from '../utils/format'
import { unitCodeLabels } from '../utils/units'
import { DataTable } from './ui'

interface AddToEstimateModalProps {
  open: boolean
  items: EstimateItem[]
  /** Job the lines belong to (pre-selects that job's estimates and links a new estimate to it). */
  projectId?: string | null
  /** Title suggested for a new estimate. */
  suggestedTitle?: string
  onClose: () => void
}

/** Dialog that appends take-off lines to an estimate. */
export default function AddToEstimateModal({ open, items, projectId, suggestedTitle, onClose }: AddToEstimateModalProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  // themed confirm dialog (the static Modal.confirm ignores the app theme)
  const { modal } = App.useApp()
  const [mode, setMode] = useState<'existing' | 'new'>('existing')
  const [estimateId, setEstimateId] = useState<string>()
  const [title, setTitle] = useState(suggestedTitle ?? '')
  const [saving, setSaving] = useState(false)

  const { data: estimates } = useQuery({
    queryKey: [...queryKeys.estimates, 'picker', projectId ?? 'all'],
    queryFn: () => getData<Paged<EstimateRow>>('/estimates', { project_id: projectId ?? undefined, page_size: 50 }),
    enabled: open,
  })
  const usable = (estimates?.items ?? []).filter((estimate) => estimate.status_code === 'draft' || estimate.status_code === 'sent')
  const effectiveMode = usable.length ? mode : 'new'
  const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0)

  /** Creates the estimate when needed, appends the lines and offers to open it. */
  const onAdd = async () => {
    setSaving(true)
    const result = await runAction(async () => {
      const targetId = effectiveMode === 'new'
        ? (await postData<EstimateDetail>('/estimates', { title: title || suggestedTitle || 'New estimate', project_id: projectId ?? null })).public_id
        : estimateId
      if (!targetId) throw new Error('Pick an estimate first')
      return postData<EstimateDetail>(`/estimates/${targetId}/items`, { items })
    }, (estimate) => `Added ${items.length} lines to ${estimate.estimate_number}`)
    setSaving(false)
    if (!result) return
    queryClient.invalidateQueries({ queryKey: queryKeys.estimates })
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard })
    if (projectId) queryClient.invalidateQueries({ queryKey: queryKeys.project(projectId) })
    onClose()
    modal.confirm({ title: `${result.estimate_number} updated`, content: `Total is now ${fmtMoney(result.totals.total, result.currency)}.`,
                    okText: 'Open estimate', cancelText: 'Stay here', onOk: () => navigate(`/estimates/${result.public_id}`) })
  }

  return (
    <Modal open={open} onCancel={onClose} title="Add to estimate" width={720} destroyOnHidden
           footer={[<Button key="cancel" onClick={onClose}>Cancel</Button>,
                    <Button key="add" type="primary" loading={saving} disabled={!items.length || (effectiveMode === 'existing' && !estimateId)} onClick={onAdd}>
                      Add {items.length} lines</Button>]}>
      <div className="flex flex-col gap-3">
        <DataTable<EstimateItem> rowKey={(item) => `${item.item_code}-${item.description}`} dataSource={items}
          columns={[
            { title: 'Item', dataIndex: 'description' },
            { title: 'Qty', dataIndex: 'quantity', align: 'right', width: 90, render: (quantity: number) => <span className="num">{quantity}</span> },
            { title: 'Unit', dataIndex: 'unit_code', width: 70, render: (code: string) => unitCodeLabels[code] ?? code },
            { title: 'Price', dataIndex: 'unit_price', align: 'right', width: 90, render: (price: number) => <span className="num">{fmtMoney(price)}</span> },
            { title: 'Total', key: 'total', align: 'right', width: 100, render: (_, item) => <span className="num">{fmtMoney(item.quantity * item.unit_price)}</span> },
          ]}
          summary={() => <tr><td colSpan={4} className="px-2 py-1 text-right font-semibold">Subtotal</td><td className="num px-2 py-1 text-right font-semibold">{fmtMoney(subtotal)}</td></tr>} />
        {usable.length > 0 && (
          <Radio.Group value={effectiveMode} onChange={(event) => setMode(event.target.value)}
                       options={[{ value: 'existing', label: 'Add to an open estimate' }, { value: 'new', label: 'Start a new estimate' }]} />
        )}
        {effectiveMode === 'existing'
          ? <Select placeholder="Pick an estimate" value={estimateId} onChange={setEstimateId} showSearch optionFilterProp="label"
                    options={usable.map((estimate) => ({ value: estimate.public_id, label: `${estimate.estimate_number} · ${estimate.title}${estimate.project_name ? ` · ${estimate.project_name}` : ''}` }))} />
          : <Input placeholder="Estimate title" value={title} onChange={(event) => setTitle(event.target.value)} />}
      </div>
    </Modal>
  )
}
