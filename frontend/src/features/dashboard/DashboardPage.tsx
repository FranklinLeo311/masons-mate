/**
 * Dashboard: KPI tiles that count up (active jobs, open estimates and their value, accepted work, people on site
 * today and today's wages), quick-action tiles, the job pipeline by status, recent jobs and estimates.
 */
import { useQuery } from '@tanstack/react-query'
import { Button, Card } from 'antd'
import { motion } from 'motion/react'
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { getData } from '../../api/client'
import { queryKeys, useSetting } from '../../api/hooks'
import type { Dashboard } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import {
  AddIcon, AnimatedNumber, CalculatorIcon, DataTable, DesignerIcon, EmptyState, ErrorAlert, HouseCostIcon, LabourIcon, LoadingState, PageHeader,
  RevealItem, RevealList, SectionCard,
} from '../../components/ui'
import { palette } from '../../utils/colors'
import { fmtMoney, fmtMoneyShort } from '../../utils/format'
import { estimateColumns } from '../estimates/estimateShared'
import { NewProjectModal, projectColumns } from '../projects/projectShared'

/** Ant Design preset colour names used by the pick lists -> bar colours. */
const lookupBarColors: Record<string, string> = {
  default: '#8c8c8c', blue: '#1677ff', green: '#52c41a', gold: '#d4a017', cyan: '#13c2c2', red: '#ff4d4f', orange: '#fa8c16', purple: '#722ed1',
}

/** KPI tile whose number counts up. */
function KpiTile({ title, value, format, color, note }: { title: string; value: number; format: (value: number) => string; color?: string; note?: string }) {
  return (
    <Card size="small" className="h-full">
      <div className="text-[13px] opacity-60">{title}</div>
      <div className="display-title text-3xl leading-tight" style={{ color }}><AnimatedNumber value={value} format={format} /></div>
      {note && <div className="text-xs opacity-55">{note}</div>}
    </Card>
  )
}

/** Big clickable shortcut. */
function QuickAction({ icon, title, text, onClick }: { icon: ReactNode; title: string; text: string; onClick: () => void }) {
  return (
    <motion.button type="button" onClick={onClick} whileHover={{ y: -3, boxShadow: '0 8px 20px rgba(0,0,0,.08)' }} whileTap={{ scale: 0.97 }}
                   className="flex h-full w-full cursor-pointer items-start gap-3 rounded-lg border border-black/10 bg-[var(--ant-color-bg-container)] p-3 text-left">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brick/10 text-xl text-brick">{icon}</span>
      <span className="min-w-0"><span className="block font-semibold">{title}</span><span className="block text-xs opacity-60">{text}</span></span>
    </motion.button>
  )
}

/** Horizontal bars: jobs per status, with the quoted value. */
function Pipeline({ pipeline }: { pipeline: Dashboard['pipeline'] }) {
  const largest = Math.max(1, ...pipeline.map((stage) => stage.count))
  if (!pipeline.length) return <EmptyState description="No jobs yet." />
  return (
    <div className="flex flex-col gap-2">
      {pipeline.map((stage, index) => (
        <div key={stage.status_code} className="grid grid-cols-[110px_minmax(0,1fr)_110px] items-center gap-3 text-sm">
          <span className="truncate">{stage.name}</span>
          <div className="h-5 rounded bg-black/[.05]">
            <motion.div className="flex h-5 items-center justify-end rounded pr-2 text-xs font-semibold text-white"
                        initial={{ width: 0 }} animate={{ width: `${Math.max(6, (100 * stage.count) / largest)}%` }} transition={{ duration: 0.7, delay: index * 0.06 }}
                        style={{ background: lookupBarColors[stage.color ?? 'default'] ?? palette.primary }}>{stage.count}</motion.div>
          </div>
          <span className="num text-right text-xs opacity-70">{fmtMoneyShort(stage.value)}</span>
        </div>
      ))}
    </div>
  )
}

/** Greeting for the time of day ("Vanakkam" for Tamil Nadu). */
function greeting(state: string) {
  if (state === 'Tamil Nadu') return 'Vanakkam'
  const hour = new Date().getHours()
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}

/** Dashboard screen. */
export default function DashboardPage() {
  const navigate = useNavigate()
  const { can, user } = useAuth()
  const state = useSetting<string>('region.state', '')
  const [creating, setCreating] = useState(false)
  const { data, isLoading, error } = useQuery({ queryKey: queryKeys.dashboard, queryFn: () => getData<Dashboard>('/dashboard') })

  if (isLoading) return <LoadingState fill label="Getting your sites ready…" />
  if (error || !data) return <div className="page"><ErrorAlert title="The dashboard could not be loaded." /></div>
  const whole = (value: number) => String(Math.round(value))

  return (
    <div className="page">
      <PageHeader title={`${greeting(String(state))}${user?.full_name ? `, ${user.full_name.split(' ')[0]}` : ''}`}
        extra={can('projects:write') && <Button type="primary" icon={<AddIcon />} onClick={() => setCreating(true)}>New job</Button>} />
      <RevealList className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
        <RevealItem><KpiTile title="Active jobs" value={data.active_projects} format={whole} /></RevealItem>
        <RevealItem><KpiTile title={`Open estimates (${data.open_estimates})`} value={data.open_estimate_value} format={(value) => fmtMoneyShort(value)} color={palette.chalk} /></RevealItem>
        <RevealItem><KpiTile title="Accepted work" value={data.accepted_value} format={(value) => fmtMoneyShort(value)} color={palette.ok} /></RevealItem>
        <RevealItem><KpiTile title="On site today" value={data.on_site_today ?? 0} format={whole} note={`of ${data.worker_count ?? 0} workers`} /></RevealItem>
        <RevealItem><KpiTile title="Wages today" value={data.wages_today ?? 0} format={(value) => fmtMoney(value, undefined, 0)} color={palette.primary} /></RevealItem>
        <RevealItem><KpiTile title="Home designs" value={data.design_count} format={whole} /></RevealItem>
      </RevealList>
      <RevealList className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <RevealItem><QuickAction icon={<HouseCostIcon />} title="House cost" text="Budget a new house by sq ft, G+1, EMI" onClick={() => navigate('/cost')} /></RevealItem>
        <RevealItem><QuickAction icon={<LabourIcon />} title="Mark attendance" text="Present, half day, overtime, advances" onClick={() => navigate('/labour/attendance')} /></RevealItem>
        <RevealItem><QuickAction icon={<CalculatorIcon />} title="Bricks & cement" text="Walls, concrete, plaster, tiles, steel" onClick={() => navigate('/tools/wall')} /></RevealItem>
        <RevealItem><QuickAction icon={<DesignerIcon />} title="Design a home" text="Draw the plan, see it in 3D" onClick={() => navigate('/designs')} /></RevealItem>
      </RevealList>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <SectionCard title="Job pipeline"><Pipeline pipeline={data.pipeline} /></SectionCard>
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
