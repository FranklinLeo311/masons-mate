/**
 * "New design" dialog: pick a starter template (cards with a plan thumbnail), name the design and optionally link
 * it to a job, then create it and open the designer.
 */
import { useQueryClient } from '@tanstack/react-query'
import { Input, Modal, Select, Spin } from 'antd'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { postData } from '../../api/client'
import { queryKeys } from '../../api/hooks'
import type { DesignDetail } from '../../api/types'
import { SecondaryText } from '../../components/ui'
import { useApiAction } from '../../utils/notify'
import { useDesignTemplates, useProjectOptions } from './designApi'
import PlanThumbnail from './PlanThumbnail'

interface NewDesignModalProps { open: boolean; onClose: () => void; initialProjectId?: string | null }

/** Template picker + name + job, creating the design on OK. */
export default function NewDesignModal({ open, onClose, initialProjectId }: NewDesignModalProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const { data: templates, isLoading } = useDesignTemplates(open)
  const { data: projectOptions } = useProjectOptions()
  const [templateCode, setTemplateCode] = useState('starter-home')
  const [name, setName] = useState('')
  const [projectId, setProjectId] = useState<string | undefined>(initialProjectId ?? undefined)
  const [creating, setCreating] = useState(false)

  // Re-apply the job passed in when the dialog opens.
  useEffect(() => { if (open) setProjectId(initialProjectId ?? undefined) }, [open, initialProjectId])

  const chosen = templates?.find((template) => template.code === templateCode)

  /** Creates the design and opens it. */
  const onCreate = async () => {
    setCreating(true)
    const created = await runAction(() => postData<DesignDetail>('/designs', { name: name.trim() || chosen?.name || 'New design', project_id: projectId ?? null, template_code: templateCode }),
      'Design created')
    setCreating(false)
    if (!created) return
    queryClient.invalidateQueries({ queryKey: queryKeys.designs })
    if (projectId) queryClient.invalidateQueries({ queryKey: queryKeys.project(projectId) })
    onClose()
    navigate(`/designs/${created.public_id}`)
  }

  return (
    <Modal open={open} onCancel={onClose} onOk={onCreate} okText="Create and open" confirmLoading={creating} title="New design" width={820} destroyOnHidden>
      <div className="flex flex-col gap-4">
        {isLoading ? <Spin /> : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
            {(templates ?? []).map((template) => {
              const selected = template.code === templateCode
              return (
                <button key={template.code} type="button" onClick={() => setTemplateCode(template.code)}
                        className={`flex cursor-pointer flex-col gap-2 rounded-lg border-2 bg-transparent p-2 text-left transition-colors ${selected ? 'border-brick' : 'border-neutral-400/30 hover:border-neutral-400'}`}>
                  <PlanThumbnail design={template.design} size={164} />
                  <div className="font-semibold">{template.name}</div>
                  {template.description && <SecondaryText small>{template.description}</SecondaryText>}
                </button>
              )
            })}
          </div>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          <label className="flex flex-col gap-1"><span className="text-xs font-semibold opacity-70">Design name</span>
            <Input value={name} placeholder={chosen?.name ?? 'New design'} onChange={(event) => setName(event.target.value)} /></label>
          <label className="flex flex-col gap-1"><span className="text-xs font-semibold opacity-70">Job (optional)</span>
            <Select allowClear showSearch optionFilterProp="label" placeholder="No job" value={projectId} onChange={setProjectId} options={projectOptions ?? []} /></label>
        </div>
      </div>
    </Modal>
  )
}
