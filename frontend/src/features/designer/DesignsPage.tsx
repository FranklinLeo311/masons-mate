/**
 * Home Designer list: every saved design with its job, wall and unit counts; search, job filter, "New design"
 * (also opened by /designs?new=1&project=<job id>, which the job page links to), duplicate (Option A / Option B
 * variants of a design) and archive.
 */
import { useQueryClient } from '@tanstack/react-query'
import { Button, Popconfirm, Select } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { postData } from '../../api/client'
import { queryKeys } from '../../api/hooks'
import type { DesignDetail, DesignRow } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { AddIcon, ArchiveIcon, DataTable, EmptyState, IconButton, PageHeader, SearchInput, SectionCard, TimeAgo } from '../../components/ui'
import { fmtNumber } from '../../utils/format'
import { useApiAction } from '../../utils/notify'
import { useDesigns, useProjectOptions } from './designApi'
import { DuplicateIcon } from './icons'
import NewDesignModal from './NewDesignModal'

/** Design list page. */
export default function DesignsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const { can } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [projectId, setProjectId] = useState<string | undefined>(searchParams.get('project') ?? undefined)
  const [creating, setCreating] = useState(false)
  const { data: designs, isLoading } = useDesigns(projectId, search)
  const { data: projectOptions } = useProjectOptions()

  // /designs?new=1 opens the New design dialog straight away (then the flag is dropped from the URL).
  useEffect(() => {
    if (searchParams.get('new') === '1' && can('designs:write')) {
      setCreating(true)
      const next = new URLSearchParams(searchParams); next.delete('new'); setSearchParams(next, { replace: true })
    }
  }, [searchParams, setSearchParams, can])

  /** Archives a design (it disappears from the list). */
  const archive = async (design: DesignRow) => {
    await runAction(() => postData(`/designs/${design.public_id}/archive`), `${design.name} archived`)
    queryClient.invalidateQueries({ queryKey: queryKeys.designs })
  }

  /** Copies a design (same job) and opens the copy. */
  const duplicate = async (design: DesignRow) => {
    const copy = await runAction(() => postData<DesignDetail>(`/designs/${design.public_id}/duplicate`, {}), (created) => `${created.name} created`)
    if (!copy) return
    queryClient.invalidateQueries({ queryKey: queryKeys.designs })
    navigate(`/designs/${copy.public_id}`)
  }

  const columns = useMemo(() => [
    { title: 'Design', dataIndex: 'name', render: (name: string, design: DesignRow) => <Link to={`/designs/${design.public_id}`} className="font-semibold">{name}</Link> },
    { title: 'Job', dataIndex: 'project_name', width: 220, render: (projectName: string | null, design: DesignRow) => (projectName && design.project_id ? <Link to={`/projects/${design.project_id}`}>{projectName}</Link> : '—') },
    { title: 'Walls', dataIndex: 'wall_count', width: 80, align: 'right' as const, render: (count: number) => <span className="num">{count}</span> },
    { title: 'Bricks / blocks', dataIndex: 'unit_count', width: 130, align: 'right' as const, render: (count: number) => <span className="num">{fmtNumber(count)}</span> },
    { title: 'Updated', dataIndex: 'updated_at', width: 140, render: (updated: string) => <TimeAgo value={updated} /> },
    ...(can('designs:write') ? [{
      title: '', key: 'actions', width: 90,
      render: (_: unknown, design: DesignRow) => (
        <span onClick={(event) => event.stopPropagation()} className="flex gap-1">
          <IconButton tooltip="Duplicate (Option A / Option B)" type="text" icon={<DuplicateIcon />} onClick={() => duplicate(design)} />
          <Popconfirm title={`Archive ${design.name}?`} okText="Archive" onConfirm={() => archive(design)}>
            <IconButton tooltip="Archive" type="text" icon={<ArchiveIcon />} />
          </Popconfirm>
        </span>
      ),
    }] : []),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [can])

  return (
    <div className="page">
      <PageHeader title="Home Designer" meta={<span className="text-sm opacity-60">Draw walls, see them brick by brick in 3D, get the take-off.</span>}
                  extra={can('designs:write') && <Button type="primary" icon={<AddIcon />} onClick={() => setCreating(true)}>New design</Button>} />
      <SectionCard>
        <div className="mb-3 flex flex-wrap gap-2">
          <SearchInput placeholder="Search designs" className="max-w-xs" onSearch={setSearch} />
          <Select allowClear showSearch optionFilterProp="label" placeholder="All jobs" className="min-w-[220px]" value={projectId} onChange={setProjectId} options={projectOptions ?? []} />
        </div>
        <DataTable<DesignRow> rowKey="public_id" loading={isLoading} dataSource={designs ?? []} columns={columns} striped
                              onRowClick={(design) => navigate(`/designs/${design.public_id}`)}
                              emptyText={<EmptyState description="No designs yet. Start one from a template: a house shell, a garage or a garden wall." />} />
      </SectionCard>
      <NewDesignModal open={creating} onClose={() => setCreating(false)} initialProjectId={projectId} />
    </div>
  )
}
