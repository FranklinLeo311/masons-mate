/**
 * Calculators screen (route /tools/:tool): one tab per tool. `?takeoff=<id>` reloads a saved take-off's inputs
 * into its tool, so a job's saved take-offs open ready to adjust.
 */
import { useQuery } from '@tanstack/react-query'
import { Tabs } from 'antd'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { getData } from '../../api/client'
import type { TakeoffDetail } from '../../api/types'
import { InfoAlert, LoadingState, PageHeader } from '../../components/ui'
import { calculatorTools } from '../../config/app'
import ConcreteCalculator from './ConcreteCalculator'
import CoursingCalculator from './CoursingCalculator'
import MortarCalculator from './MortarCalculator'
import PaversCalculator from './PaversCalculator'
import WallCalculator from './WallCalculator'
import PlasterCalculator from './PlasterCalculator'
import TilesCalculator from './TilesCalculator'
import PaintCalculator from './PaintCalculator'
import SteelCalculator from './SteelCalculator'
import LandConverter from './LandConverter'

/** Tab page hosting every calculator. */
export default function CalculatorsPage() {
  const { tool = 'wall' } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const takeoffId = searchParams.get('takeoff')
  const { data: takeoff, isLoading } = useQuery({
    queryKey: ['takeoffs', takeoffId], queryFn: () => getData<TakeoffDetail>(`/takeoffs/${takeoffId}`), enabled: !!takeoffId,
  })

  if (!calculatorTools.some((entry) => entry.key === tool)) return <Navigate to="/tools/wall" replace />
  // saved inputs apply only to their own tool; the key remounts the tool so its state starts from them
  const savedInputs = takeoff && takeoff.tool === tool ? takeoff.inputs : undefined
  const toolKey = `${tool}-${savedInputs ? takeoff?.public_id : 'fresh'}`

  /** Renders the calculator for a tab. */
  const renderTool = (key: string) => {
    if (key !== tool) return null
    if (takeoffId && isLoading) return <LoadingState />
    switch (key) {
      case 'wall': return <WallCalculator key={toolKey} initialInputs={savedInputs} />
      case 'concrete': return <ConcreteCalculator key={toolKey} initialInputs={savedInputs} />
      case 'mortar': return <MortarCalculator key={toolKey} initialInputs={savedInputs} />
      case 'coursing': return <CoursingCalculator key={toolKey} initialInputs={savedInputs} />
      case 'plaster': return <PlasterCalculator key={toolKey} initialInputs={savedInputs} />
      case 'tiles': return <TilesCalculator key={toolKey} initialInputs={savedInputs} />
      case 'paint': return <PaintCalculator key={toolKey} initialInputs={savedInputs} />
      case 'steel': return <SteelCalculator key={toolKey} initialInputs={savedInputs} />
      case 'land': return <LandConverter key={toolKey} />
      default: return <PaversCalculator key={toolKey} initialInputs={savedInputs} />
    }
  }

  return (
    <div className="page">
      <PageHeader title="Calculators" />
      {savedInputs && (
        <InfoAlert closable onClose={() => setSearchParams({})} title={`Loaded saved take-off "${takeoff?.title}". Changes are not saved until you use Save to job.`} />
      )}
      <Tabs activeKey={tool} onChange={(key) => navigate(`/tools/${key}`)} destroyOnHidden
            items={calculatorTools.map((entry) => ({ key: entry.key, label: entry.label, children: renderTool(entry.key) }))} />
    </div>
  )
}
