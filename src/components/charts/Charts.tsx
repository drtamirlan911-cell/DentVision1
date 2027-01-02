import type { ReactNode } from 'react'
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, AreaChart, Area,
  PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from 'recharts'
import { cn } from '@/lib/utils'

const COLORS = [
  'var(--dv-gold)',
  'var(--brand-teal)',
  'var(--dv-info)',
  'var(--dv-success)',
  'var(--dv-warning)',
  'var(--brand-cyan)',
  'var(--dv-error)',
  'var(--dv-text-muted)',
]
const GRID_PROPS = { strokeDasharray: '3 4', stroke: 'var(--dv-border-subtle)', vertical: false }
const AXIS_TICK = { fontSize: 11, fill: 'var(--dv-text-muted)' }
const TOOLTIP_STYLE = {
  backgroundColor: 'var(--dv-surface-1)',
  border: '1px solid var(--dv-border-subtle)',
  borderRadius: 12,
  color: 'var(--dv-text-primary)',
  boxShadow: 'var(--dv-elev-2)',
  fontSize: 12,
  padding: 10,
}
const TOOLTIP_LABEL_STYLE = { color: 'var(--dv-text-secondary)', fontWeight: 600 }
const TOOLTIP_ITEM_STYLE = { color: 'var(--dv-text-primary)' }
const LEGEND_STYLE = { color: 'var(--dv-text-secondary)', fontSize: 11, paddingTop: 8 }

interface ChartProps {
  data: any[]
  xKey: string
  yKey: string
  height?: number
  color?: string
  showGrid?: boolean
  showTooltip?: boolean
  showLegend?: boolean
  formatter?: (value: number) => string
  ariaLabel?: string
  emptyLabel?: string
  className?: string
}

interface PieChartProps {
  data: { name: string; value: number }[]
  height?: number
  showLegend?: boolean
  innerRadius?: number
  outerRadius?: number
  ariaLabel?: string
  emptyLabel?: string
  className?: string
}

interface MultiLineProps {
  data: any[]
  xKey: string
  lines: { key: string; color: string; name: string }[]
  height?: number
  showGrid?: boolean
  showTooltip?: boolean
  showLegend?: boolean
  formatter?: (value: number) => string
  ariaLabel?: string
  emptyLabel?: string
  className?: string
}

interface ChartFrameProps {
  height: number
  dataLength: number
  ariaLabel?: string
  emptyLabel?: string
  className?: string
  children: ReactNode
}

/** Keeps chart geometry stable and announces empty datasets instead of rendering a blank canvas. */
function ChartFrame({
  height,
  dataLength,
  ariaLabel = 'График данных',
  emptyLabel = 'Нет данных за выбранный период',
  className,
  children,
}: ChartFrameProps) {
  return (
    <div
      role={dataLength > 0 ? 'img' : 'status'}
      aria-label={dataLength > 0 ? ariaLabel : undefined}
      aria-live={dataLength === 0 ? 'polite' : undefined}
      className={cn('w-full min-w-0', className)}
      style={{ height, minHeight: 180 }}
    >
      {dataLength > 0 ? children : (
        <div className="grid h-full place-items-center rounded-xl border border-dashed border-bdr-subtle bg-surface-2/40 px-4 text-center text-sm text-txt-muted">
          {emptyLabel}
        </div>
      )}
    </div>
  )
}

function ChartTooltip({ formatter }: { formatter?: (value: number) => string }) {
  return (
    <Tooltip
      contentStyle={TOOLTIP_STYLE}
      labelStyle={TOOLTIP_LABEL_STYLE}
      itemStyle={TOOLTIP_ITEM_STYLE}
      cursor={{ fill: 'var(--dv-surface-raised-hover)' }}
      formatter={formatter ? (value) => formatter(Number(value)) : undefined}
    />
  )
}

function ChartAxes({ xKey, formatter }: { xKey: string; formatter?: (value: number) => string }) {
  return (
    <>
      <XAxis dataKey={xKey} tick={AXIS_TICK} axisLine={false} tickLine={false} tickMargin={8} minTickGap={18} />
      <YAxis width={56} tick={AXIS_TICK} axisLine={false} tickLine={false} tickMargin={8} tickFormatter={formatter} />
    </>
  )
}

export function AreaChartComponent({
  data, xKey, yKey, height = 300, color = 'var(--dv-gold)',
  showGrid = true, showTooltip = true, showLegend = false, formatter,
  ariaLabel = 'График динамики показателя', emptyLabel, className,
}: ChartProps) {
  return (
    <ChartFrame height={height} dataLength={data.length} ariaLabel={ariaLabel} emptyLabel={emptyLabel} className={className}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
          {showGrid && <CartesianGrid {...GRID_PROPS} />}
          <ChartAxes xKey={xKey} formatter={formatter} />
          {showTooltip && <ChartTooltip formatter={formatter} />}
          {showLegend && <Legend wrapperStyle={LEGEND_STYLE} />}
          <Area
            type="monotone" dataKey={yKey} stroke={color} fill={color}
            fillOpacity={0.12} strokeWidth={2.25}
            activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--dv-surface-1)' }}
            isAnimationActive={data.length <= 60} animationDuration={420} animationEasing="ease-out"
          />
        </AreaChart>
      </ResponsiveContainer>
    </ChartFrame>
  )
}

export function LineChartComponent({
  data, xKey, yKey, height = 300, color = 'var(--dv-gold)',
  showGrid = true, showTooltip = true, showLegend = false, formatter,
  ariaLabel = 'Линейный график динамики показателя', emptyLabel, className,
}: ChartProps) {
  return (
    <ChartFrame height={height} dataLength={data.length} ariaLabel={ariaLabel} emptyLabel={emptyLabel} className={className}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
          {showGrid && <CartesianGrid {...GRID_PROPS} />}
          <ChartAxes xKey={xKey} formatter={formatter} />
          {showTooltip && <ChartTooltip formatter={formatter} />}
          {showLegend && <Legend wrapperStyle={LEGEND_STYLE} />}
          <Line
            type="monotone" dataKey={yKey} stroke={color} strokeWidth={2.25} dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--dv-surface-1)' }}
            isAnimationActive={data.length <= 60} animationDuration={420} animationEasing="ease-out"
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  )
}

export function BarChartComponent({
  data, xKey, yKey, height = 300, color = 'var(--dv-gold)',
  showGrid = true, showTooltip = true, showLegend = false, formatter,
  ariaLabel = 'Столбчатая диаграмма показателя', emptyLabel, className,
}: ChartProps) {
  return (
    <ChartFrame height={height} dataLength={data.length} ariaLabel={ariaLabel} emptyLabel={emptyLabel} className={className}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
          {showGrid && <CartesianGrid {...GRID_PROPS} />}
          <ChartAxes xKey={xKey} formatter={formatter} />
          {showTooltip && <ChartTooltip formatter={formatter} />}
          {showLegend && <Legend wrapperStyle={LEGEND_STYLE} />}
          <Bar
            dataKey={yKey} fill={color} radius={[6, 6, 0, 0]} maxBarSize={44}
            isAnimationActive={data.length <= 60} animationDuration={420} animationEasing="ease-out"
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  )
}

export function DonutChartComponent({
  data, height = 300, showLegend = true, innerRadius = 60, outerRadius = 100,
  ariaLabel = 'Круговая диаграмма распределения', emptyLabel, className,
}: PieChartProps) {
  return (
    <ChartFrame height={height} dataLength={data.length} ariaLabel={ariaLabel} emptyLabel={emptyLabel} className={className}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data} cx="50%" cy="50%" innerRadius={innerRadius} outerRadius={outerRadius}
            paddingAngle={3} cornerRadius={4} dataKey="value"
            stroke="var(--dv-surface-1)" strokeWidth={2}
            isAnimationActive={data.length <= 60} animationDuration={420} animationEasing="ease-out"
          >
            {data.map((_, index) => <Cell key={index} fill={COLORS[index % COLORS.length]} />)}
          </Pie>
          <ChartTooltip />
          {showLegend && <Legend wrapperStyle={LEGEND_STYLE} />}
        </PieChart>
      </ResponsiveContainer>
    </ChartFrame>
  )
}

export function MultiLineChart({
  data, xKey, lines, height = 300, showGrid = true, showTooltip = true,
  showLegend = true, formatter, ariaLabel = 'Многолинейный график показателей',
  emptyLabel, className,
}: MultiLineProps) {
  return (
    <ChartFrame height={height} dataLength={data.length} ariaLabel={ariaLabel} emptyLabel={emptyLabel} className={className}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
          {showGrid && <CartesianGrid {...GRID_PROPS} />}
          <ChartAxes xKey={xKey} formatter={formatter} />
          {showTooltip && <ChartTooltip formatter={formatter} />}
          {showLegend && <Legend wrapperStyle={LEGEND_STYLE} />}
          {lines.map((line) => (
            <Line
              key={line.key} type="monotone" dataKey={line.key} stroke={line.color}
              name={line.name} strokeWidth={2.25} dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--dv-surface-1)' }}
              isAnimationActive={data.length <= 60} animationDuration={420} animationEasing="ease-out"
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  )
}
