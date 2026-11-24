/**
 * Card building blocks: the small section card used on every screen and the KPI statistic card.
 */
import { Card, Statistic, type CardProps, type StatisticProps } from 'antd'

/** Small Ant Design card - the app's standard panel/section container. */
export function SectionCard(props: CardProps) {
  return <Card size="small" {...props} />
}

/** KPI tile: a small card with one statistic; `color` tints the value. */
export function StatCard({ color, ...props }: StatisticProps & { color?: string }) {
  return (
    <Card size="small">
      <Statistic {...props} styles={color ? { content: { color } } : undefined} />
    </Card>
  )
}
