/**
 * Estimates list: server-paged table with search and a status filter (estimate_status pick list), and "New estimate".
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Button, Select } from 'antd'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getData } from '../../api/client'
import { queryKeys, useLookups } from '../../api/hooks'
import type { EstimateRow, Paged } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { AddIcon, DataTable, EmptyState, PageHeader, SearchInput, SectionCard } from '../../components/ui'
import { appConfig } from '../../config/app'
import { estimateColumns, NewEstimateModal } from './estimateShared'

/** Estimates list screen. */
export default function EstimatesPage() {
  const navigate = useNavigate()
  const { can } = useAuth()
  const statuses = useLookups('estimate_status')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<string>()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(appConfig.defaultPageSize)
  const [creating, setCreating] = useState(false)

  const params = { search: search || undefined, status, page, page_size: pageSize }
  const { data, isFetching } = useQuery({
    queryKey: [...queryKeys.estimates, params], queryFn: () => getData<Paged<EstimateRow>>('/estimates', params), placeholderData: keepPreviousData,
  })

  return (
    <div className="page">
      <PageHeader title="Estimates" meta={data ? <span className="opacity-60">{data.total}</span> : null}
                  extra={can('estimates:write') && <Button type="primary" icon={<AddIcon />} onClick={() => setCreating(true)}>New estimate</Button>} />
      <SectionCard>
        <div className="mb-3 flex flex-wrap gap-2">
          <SearchInput className="max-w-xs" placeholder="Number, title or client" onSearch={(value) => { setSearch(value.trim()); setPage(1) }} />
          <Select allowClear placeholder="All statuses" className="w-44" value={status} onChange={(value) => { setStatus(value); setPage(1) }}
                  options={statuses.map((entry) => ({ value: entry.code, label: entry.name }))} />
        </div>
        <DataTable<EstimateRow> rowKey="public_id" loading={isFetching} dataSource={data?.items} columns={estimateColumns()} striped
          onRowClick={(row) => navigate(`/estimates/${row.public_id}`)}
          emptyText={<EmptyState description="No estimates yet. Start one here, or use Add to estimate on any calculator or design." />}
          pagination={{ current: page, pageSize, total: data?.total ?? 0, showSizeChanger: true, pageSizeOptions: appConfig.pageSizes.map(String),
                        onChange: (nextPage, nextSize) => { setPage(nextPage); setPageSize(nextSize) } }} />
      </SectionCard>
      <NewEstimateModal open={creating} onClose={() => setCreating(false)} />
    </div>
  )
}
