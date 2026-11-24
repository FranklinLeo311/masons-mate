/**
 * "Extract selection to new design…": saves the selected walls (with their openings) and labels as a new design
 * (POST /designs, then PUT with the extracted plan), optionally removing them from this design, and offers to open it.
 */
import { useQueryClient } from '@tanstack/react-query'
import { App, Input, Modal, Radio } from 'antd'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { postData, putData } from '../../api/client'
import { queryKeys } from '../../api/hooks'
import type { Design, DesignDetail } from '../../api/types'
import { SecondaryText } from '../../components/ui'
import { useApiAction } from '../../utils/notify'
import { extractDesign, removeGroup, type GroupIds } from './designModel'

interface ExtractDesignModalProps {
  open: boolean
  design: Design
  group: GroupIds
  projectId: string | null
  defaultName: string
  /** Applies "remove from this design" as one undo step. */
  commit: (change: (design: Design) => Design) => void
  onClose: () => void
  onDone: () => void
}

/** Dialog that splits the selection off into its own design. */
export default function ExtractDesignModal({ open, design, group, projectId, defaultName, commit, onClose, onDone }: ExtractDesignModalProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const { modal } = App.useApp()
  const [name, setName] = useState(defaultName)
  const [mode, setMode] = useState<'keep' | 'move'>('keep')
  const [saving, setSaving] = useState(false)

  /** Creates the new design and fills it with the selection. */
  const onSave = async () => {
    setSaving(true)
    const created = await runAction(async () => {
      const blank = await postData<DesignDetail>('/designs', { name: name.trim() || defaultName, project_id: projectId, template_code: 'blank' })
      return putData<DesignDetail>(`/designs/${blank.public_id}`, { name: blank.name, project_id: projectId, design: extractDesign(design, group) })
    }, (detail) => `${detail.name} saved as a new design`)
    setSaving(false)
    if (!created) return
    if (mode === 'move') commit((current) => removeGroup(current, group))
    queryClient.invalidateQueries({ queryKey: queryKeys.designs })
    onDone()
    modal.confirm({ title: `${created.name} created`, content: mode === 'move' ? 'The selection was moved out of this design (save this design to keep that change).' : 'This design is unchanged.',
                    okText: 'Open it', cancelText: 'Stay here', onOk: () => navigate(`/designs/${created.public_id}`) })
  }

  return (
    <Modal open={open} onCancel={onClose} onOk={onSave} okText="Create design" confirmLoading={saving} title="Extract selection to a new design" destroyOnHidden>
      <div className="flex flex-col gap-3">
        <SecondaryText small>{group.wallIds.length} walls and {group.labelIds.length} labels (with their doors and windows) become a design of their own, e.g. the garage or a garden wall priced separately.</SecondaryText>
        <label className="flex flex-col gap-1"><span className="text-xs font-semibold opacity-70">New design name</span>
          <Input value={name} onChange={(event) => setName(event.target.value)} /></label>
        <Radio.Group value={mode} onChange={(event) => setMode(event.target.value)}
                     options={[{ value: 'keep', label: 'Copy it (keep it in this design too)' }, { value: 'move', label: 'Move it (remove it from this design)' }]} />
      </div>
    </Modal>
  )
}
