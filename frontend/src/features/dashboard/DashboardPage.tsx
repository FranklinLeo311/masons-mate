/**
 * Dashboard: KPI tiles (active jobs, open estimates and their value, accepted work, designs), the job pipeline by
 * status, recent jobs and estimates, and quick actions.
 */
import { useQuery } from '@tanstack/react-query'
import { Button } from 'antd'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getData } from '../../api/client'
import { queryKeys, useSetting } from '../../api/hooks'
import type { Dashboard } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { AddIcon, CalculatorIcon, DataTable, DesignerIcon, EmptyState, ErrorAlert, LoadingState, PageHeader, SectionCard, StatCard } from '../../components/ui'
import { palette } from '../../utils/colors'
import { fmtMoney } from '../../utils/format'
import { estimateColumns } from '../estimates/estimateShared'
import { NewProjectModal, projectColumns } from '../projects/projectShared'

/** Ant Design preset colour names used by the pick lists -> bar colours. */
const lookupBarColors: Record<string, string> = {
  default: '#8c8c8c', blue: '#1677ff', green: '#52c41a', gold: '#d4a017', cyan: '#13c2c2', red: '#ff4d4f', orange: '#fa8c16', purple: '#722ed1',
}

/** Horizontal bars: jobs per status, with the quoted value. */
function Pipeline({ pipeline, currency }: { pipeline: Dashboard['pipeline']; currency: string }) {
  const largest = Math.max(1, ...pipeline.map((stage) => stage.count))
  if (!pipeline.length) return <EmptyState description="No jobs yet." />
  return (
    <div className="flex flex-col gap-2">
      {pipeline.map((stage) => (
        <div key={stage.status_code} className="grid grid-cols-[110px_minmax(0,1fr)_110px] items-center gap-3 text-sm">
          <span className="truncate">{stage.name}</span>
          <div className="h-5 rounded bg-black/[.05]">
            <div className="flex h-5 items-center justify-end rounded pr-2 text-xs font-semibold text-white"
                 style={{ width: `${Math.max(6, (100 * stage.count) / largest)}%`, background: lookupBarColors[stage.color ?? 'default'] ?? palette.primary }}>{stage.count}</div>
          </div>
          <span className="num text-right text-xs opacity-70">{fmtMoney(stage.value, currency)}</span>
        </div>
      ))}
    </div>
  )
}

/** Dashboard screen. */
export default function DashboardPage() {
  const navigate = useNavigate()
  const { can, user } = useAuth()
  const currency = useSetting<string>('estimate.currency', '$')
  const [creating, setCreating] = useState(false)
  const { data, isLoading, error } = useQuery({ queryKey: queryKeys.dashboard, queryFn: () => getData<Dashboard>('/dashboard') })

  if (isLoading) return <LoadingState fill />
  if (error || !data) return <div className="page"><ErrorAlert title="The dashboard could not be loaded." /></div>

  return (
    <div className="page">
      <PageHeader title={`Good to see you${user?.full_name ? `, ${user.full_name.split(' ')[0]}` : ''}`}
        extra={<>
          {can('projects:write') && <Button type="primary" icon={<AddIcon />} onClick={() => setCreating(true)}>New job</Button>}
          <Button icon={<DesignerIcon />} onClick={() => navigate('/designs')}>Design a home</Button>
          <Button icon={<CalculatorIcon />} onClick={() => navigate('/tools/wall')}>Calculators</Button>
        </>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard title="Active jobs" value={data.active_projects} />
        <StatCard title={`Open estimates (${data.open_estimates})`} value={fmtMoney(data.open_estimate_value, currency)} color={palette.chalk} />
        <StatCard title="Accepted work" value={fmtMoney(data.accepted_value, currency)} color={palette.ok} />
        <StatCard title="Home designs" value={data.design_count} />
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <SectionCard title="Job pipeline"><Pipeline pipeline={data.pipeline} currency={currency} /></SectionCard>
        <SectionCard title="Recent jobs" extra={<Button size="small" type="link" onClick={() => navigate('/projects')}>All jobs</Button>}>
          <DataTable rowKey="public_id" dataSource={data.recent_projects} columns={projectColumns(true)} onRowClick={(row) => navigate(`/projects/${row.public_id}`)}
                     emptyText={<EmptyState description="No jobs yet." />} />
        </SectionCard>
      </div>
      <SectionCard title="Recent estimates" extra={<Button size="small" type="link" onClick={() => navigate('/estimates')}>All estimates</Button>}>
        <DataTable rowKey="public_id" dataSource={data.recent_estimates} columns={estimateColumns()} onRowClick={(row) => navigate(`/estimates/${row.public_id}`)}
                   emptyText={<EmptyState description="No estimates yet. Every calculator has an Add to estimate button." />} />
      </SectionCard>
      <NewProjectModal open={creating} onClose={() => setCreating(false)} />
    </div>
  )
}
