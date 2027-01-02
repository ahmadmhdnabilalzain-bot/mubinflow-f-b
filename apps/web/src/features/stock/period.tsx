import { addDays, localDate } from '@mubinflow/core'
import { useState } from 'react'
import { useT } from '@/shared/i18n'
import { TextField } from '@/shared/ui'

/** From and to, starting with the last four weeks. */
export function usePeriod() {
  const t = useT('stock')
  const [period, setPeriod] = useState(() => {
    const to = localDate(new Date())
    return { from: addDays(to, -27), to }
  })
  const field = (key: 'from' | 'to') => (
    <TextField
      type="date"
      label={t(`period.${key}`)}
      value={period[key]}
      onChange={(e) => e.target.value && setPeriod({ ...period, [key]: e.target.value })}
    />
  )
  return {
    period,
    fields: (
      <div className="mb-5 flex flex-wrap gap-3">
        {field('from')}
        {field('to')}
      </div>
    ),
  }
}
