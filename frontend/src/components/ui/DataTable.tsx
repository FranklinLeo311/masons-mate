/**
 * Table with the app's defaults (small size, no pagination unless asked) plus shortcuts
 * for the empty-state text, clickable rows and striped (alternate-tint) rows. Tables get a minimum width from their
 * columns, so on narrow screens they scroll sideways instead of squeezing columns to one character per line.
 */
import { Table, type TableProps } from 'antd'
import type { ReactNode } from 'react'

export interface DataTableProps<T> extends TableProps<T> {
  /** Shown when there are no rows (text or an EmptyState). */
  emptyText?: ReactNode
  /** Makes rows clickable (pointer cursor) and calls this with the clicked row. */
  onRowClick?: (row: T) => void
  /** Tints every second row (same tint as the review field list) so long tables are easier to follow. */
  striped?: boolean
}

/** Width assumed for a column without its own width when working out the table's minimum width. */
const DEFAULT_COLUMN_WIDTH = 140

/** Minimum table width: the columns' own widths, or the default width for columns without one. */
function minimumWidth<T>(columns: TableProps<T>['columns']): number {
  return (columns ?? []).reduce((total, column) => total + (typeof column.width === 'number' ? column.width : DEFAULT_COLUMN_WIDTH), 0)
}

/** Ant Design table with app defaults; any Table prop can still be passed and wins over the defaults. */
export function DataTable<T extends object>({ emptyText, onRowClick, striped, rowClassName, scroll, ...props }: DataTableProps<T>) {
  /** The caller's row class plus the stripe class on odd rows. */
  const rowClass: TableProps<T>['rowClassName'] = (row, index, indent) => {
    const own = typeof rowClassName === 'function' ? rowClassName(row, index, indent) : rowClassName ?? ''
    return `${own} ${striped && index % 2 ? 'table-row-alt' : ''}`.trim()
  }
  return (
    <Table<T>
      size="small" pagination={false}
      locale={emptyText !== undefined ? { emptyText } : undefined}
      onRow={onRowClick ? (row) => ({ onClick: () => onRowClick(row), className: 'cursor-pointer' }) : undefined}
      rowClassName={rowClass}
      scroll={scroll ?? { x: minimumWidth(props.columns) }}
      {...props}
    />
  )
}
