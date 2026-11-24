/**
 * Bricks & Prices: the unit catalog (bricks, blocks, pavers, including masons' own sizes with a 3D preview) and the
 * price book. Tab follows ?tab=units|prices.
 */
import { Tabs } from 'antd'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../../components/ui'
import PriceBookTab from './PriceBookTab'
import UnitsTab from './UnitsTab'

/** Catalog page. */
export default function CatalogPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = searchParams.get('tab') === 'prices' ? 'prices' : 'units'
  return (
    <div className="page">
      <PageHeader title="Bricks & Prices" meta={<span className="text-sm opacity-60">Every size the calculators and designer can use, and what things cost.</span>} />
      <Tabs activeKey={activeTab} onChange={(tab) => setSearchParams({ tab }, { replace: true })} items={[
        { key: 'units', label: 'Bricks, blocks & pavers', children: <UnitsTab /> },
        { key: 'prices', label: 'Price book', children: <PriceBookTab /> },
      ]} />
    </div>
  )
}
