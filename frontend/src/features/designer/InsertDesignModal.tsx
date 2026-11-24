/**
 * "Insert design…" picker: saved designs and starter templates with plan thumbnails. Picking one loads it (saved
 * designs via GET /designs/:id) and hands the normalised design back; the page then lets the user place it on the plan.
 */
import { Input, Modal, Segmented, Spin } from 'antd'
import { useState } from 'react'
import { getData } from '../../api/client'
import type { Design, DesignDetail } from '../../api/types'
import { EmptyState, SecondaryText } from '../../components/ui'
import { useApiAction } from '../../utils/notify'
import { useDesigns, useDesignTemplates } from './designApi'
import { normalizeDesign } from './designModel'
import PlanThumbnail from './PlanThumbnail'

interface InsertDesignModalProps {
  open: boolean
  /** The open design (left out of the list). */
  currentDesignId: string
  onClose: () => void
  onPick: (design: Design, name: string) => void
}

/** Picker of designs and templates to insert. */
export default function InsertDesignModal({ open, currentDesignId, onClose, onPick }: InsertDesignModalProps) {
  const runAction = useApiAction()
  const [source, setSource] = useState<'designs' | 'templates'>('designs')
  const [search, setSearch] = useState('')
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const { data: designs, isLoading: designsLoading } = useDesigns(undefined, search || undefined)
  const { data: templates, isLoading: templatesLoading } = useDesignTemplates(open)

  /** Loads a saved design and returns it. */
  const pickSaved = async (publicId: string, name: string) => {
    setLoadingId(publicId)
    const detail = await runAction(() => getData<DesignDetail>(`/designs/${publicId}`))
    setLoadingId(null)
    if (detail) onPick(normalizeDesign(detail.design), name)
  }

  const savedRows = (designs ?? []).filter((row) => row.public_id.toLowerCase() !== currentDesignId.toLowerCase())
  return (
    <Modal open={open} onCancel={onClose} footer={null} title="Insert a design" width={820} destroyOnHidden>
      <div className="flex flex-col gap-3">
        <SecondaryText small>Pick a saved design or a template. Its walls follow the cursor on the plan (R rotates); click to place them on the floor you are editing. Upper floors of the source go onto the floors above.</SecondaryText>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={source} onChange={(value) => setSource(value as 'designs' | 'templates')} options={[{ value: 'designs', label: 'Saved designs' }, { value: 'templates', label: 'Templates' }]} />
          {source === 'designs' && <Input.Search allowClear placeholder="Search designs" className="max-w-xs" onSearch={setSearch} />}
        </div>
        {(source === 'designs' ? designsLoading : templatesLoading) ? <Spin /> : (
          <div className="grid max-h-[60vh] grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 overflow-y-auto">
            {source === 'templates' && (templates ?? []).filter((template) => template.design.walls?.length).map((template) => (
              <button key={template.code} type="button" onClick={() => onPick(normalizeDesign(template.design), template.name)}
                      className="flex cursor-pointer flex-col gap-2 rounded-lg border-2 border-neutral-400/30 bg-transparent p-2 text-left hover:border-brick">
                <PlanThumbnail design={template.design} size={164} />
                <span className="font-semibold">{template.name}</span>
              </button>
            ))}
            {source === 'designs' && savedRows.map((row) => (
              <button key={row.public_id} type="button" disabled={!!loadingId} onClick={() => pickSaved(row.public_id, row.name)}
                      className="flex cursor-pointer flex-col gap-1 rounded-lg border-2 border-neutral-400/30 bg-transparent p-2 text-left hover:border-brick">
                <span className="font-semibold">{row.name}</span>
                <span className="text-xs opacity-70">{row.project_name ?? 'No job'} · {row.wall_count} walls</span>
                {loadingId === row.public_id && <Spin size="small" />}
              </button>
            ))}
            {source === 'designs' && !savedRows.length && <EmptyState description="No other saved designs yet." />}
          </div>
        )}
      </div>
    </Modal>
  )
}
