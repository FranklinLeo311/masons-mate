/**
 * Jobs list: server-paged table with search and a status filter (statuses from the project_status pick list),
 * and a "New job" button.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Button, Select } from 'antd'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getData } from '../../api/client'
import { queryKeys, useLookups } from '../../api/hooks'
import type { Paged, ProjectRow } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { AddIcon, DataTable, EmptyState, PageHeader, SearchInput, SectionCard } from '../../components/ui'
import { appConfig } from '../../config/app'
import { NewProjectModal, projectColumns } from './projectShared'

/** Jobs list screen. */
export default function ProjectsPage() {
  const navigate = useNavigate()
  const { can } = useAuth()
  const statuses = useLookups('project_status')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<string>()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(appConfig.defaultPageSize)
  const [creating, setCreating] = useState(false)

  const params = { search: search || undefined, status, page, page_size: pageSize }
  const { data, isFetching } = useQuery({
    queryKey: [...queryKeys.projects, params], queryFn: () => getData<Paged<ProjectRow>>('/projects', params), placeholderData: keepPreviousData,
  })

  return (
    <div className="page">
      <PageHeader title="Jobs" meta={data ? <span className="opacity-60">{data.total}</span> : null}
                  extra={can('projects:write') && <Button type="primary" icon={<AddIcon />} onClick={() => setCreating(true)}>New job</Button>} />
      <SectionCard>
        <div className="mb-3 flex flex-wrap gap-2">
          <SearchInput className="max-w-xs" placeholder="Job, client or address" onSearch={(value) => { setSearch(value.trim()); setPage(1) }} />
          <Select allowClear placeholder="All statuses" className="w-44" value={status} onChange={(value) => { setStatus(value); setPage(1) }}
                  options={statuses.map((entry) => ({ value: entry.code, label: entry.name }))} />
        </div>
        <DataTable<ProjectRow> rowKey="public_id" loading={isFetching} dataSource={data?.items} columns={projectColumns()} striped
          onRowClick={(row) => navigate(`/projects/${row.public_id}`)}
          emptyText={<EmptyState description={search || status ? 'No jobs match.' : 'No jobs yet. Create one to keep designs, take-offs and estimates together.'} />}
          pagination={{ current: page, pageSize, total: data?.total ?? 0, showSizeChanger: true, pageSizeOptions: appConfig.pageSizes.map(String),
                        onChange: (nextPage, nextSize) => { setPage(nextPage); setPageSize(nextSize) } }} />
      </SectionCard>
      <NewProjectModal open={creating} onClose={() => setCreating(false)} />
    </div>
  )
}
