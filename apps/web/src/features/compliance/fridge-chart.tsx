import type { Limits } from '@mubinflow/contracts'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** Temperatures of one unit over time, with the limits drawn as lines. */
export function TemperatureChart({
  readings,
  limits,
  label,
}: {
  readings: { at: string; tempTenthC: number }[]
  limits: Limits
  label: string
}) {
  const t = useT('compliance')
  const format = useFormat()
  const { lang } = useI18n()
  const data = readings.map((r) => ({ at: r.at, temp: r.tempTenthC / 10 }))
  const lines = [limits.maxTenthC, limits.minTenthC].filter((v): v is number => v !== undefined)
  const values = [...data.map((d) => d.temp), ...lines.map((v) => v / 10)]
  return (
    <figure role="img" aria-label={label} dir="ltr" className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--c-line)" vertical={false} />
          <XAxis
            dataKey="at"
            tickFormatter={(at: string) => format.date(at)}
            reversed={lang === 'ar'}
            minTickGap={32}
          />
          <YAxis
            width={36}
            domain={[Math.floor(Math.min(...values) - 2), Math.ceil(Math.max(...values) + 2)]}
            orientation={lang === 'ar' ? 'right' : 'left'}
          />
          <Tooltip
            labelFormatter={(at) => format.dateTime(String(at))}
            formatter={(v) => [t('degrees', { value: String(v) }), t('check.temperature')]}
          />
          {lines.map((v) => (
            <ReferenceLine key={v} y={v / 10} stroke="var(--c-warn)" strokeDasharray="6 4" />
          ))}
          <Line
            dataKey="temp"
            stroke="var(--c-brand)"
            strokeWidth={2}
            dot={{ r: 3 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </figure>
  )
}
