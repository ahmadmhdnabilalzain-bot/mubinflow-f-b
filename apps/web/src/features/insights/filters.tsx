import { COMPARE_WITH, type CompareWith, type InsightQuery } from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { useLocalName, useT } from '@/shared/i18n'
import { ChipGroup, SelectField, TextField } from '@/shared/ui'

const PRESETS = ['today', 'yesterday', 'week', 'month', 'this_month', 'custom'] as const
type Preset = (typeof PRESETS)[number]
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function rangeOf(preset: Exclude<Preset, 'custom'>, today: string) {
  switch (preset) {
    case 'today':
      return { from: today, to: today }
    case 'yesterday':
      return { from: addDays(today, -1), to: addDays(today, -1) }
    case 'week':
      return { from: addDays(today, -6), to: today }
    case 'month':
      return { from: addDays(today, -27), to: today }
    case 'this_month':
      return { from: `${today.slice(0, 7)}-01`, to: today }
  }
}

/** The one filter bar of every report: period, branch, and what to set it beside. */
export function useReportFilter(permission = 'insights.view') {
  const t = useT('insights')
  const localName = useLocalName()
  const { me, branch } = useSession()
  const everywhere = me.permissions.includes(permission)
  // At one in the morning a venue that closes at five is still in yesterday's business.
  const today = businessDay(new Date(), branch.closingHour)
  // A link in a message, such as a scheduled report, opens on the days it was about.
  const [search] = useSearchParams()
  const asked = { from: search.get('from') ?? '', to: search.get('to') ?? '' }
  const linked = ISO_DATE.test(asked.from) && ISO_DATE.test(asked.to)
  const [preset, setPreset] = useState<Preset>(linked ? 'custom' : 'week')
  const [custom, setCustom] = useState(linked ? asked : rangeOf('week', today))
  const [branchId, setBranchId] = useState(search.get('branchId') ?? (everywhere ? '' : branch.id))
  const [compare, setCompare] = useState<CompareWith>('none')
  const range = preset === 'custom' ? custom : rangeOf(preset, today)
  const query: InsightQuery = {
    ...range,
    ...(branchId ? { branchId } : {}),
    compare,
  }
  const dates = (key: 'from' | 'to') => (
    <TextField
      type="date"
      label={t(`filter.${key}`)}
      value={custom[key]}
      onChange={(e) => e.target.value && setCustom({ ...custom, [key]: e.target.value })}
    />
  )
  const bar = (
    <div className="mb-5 grid gap-3" data-no-print>
      <ChipGroup
        label={t('filter.period')}
        value={[preset]}
        onChange={(v) => setPreset((v.find((x) => x !== preset) as Preset) ?? preset)}
        options={PRESETS.map((p) => ({ value: p, label: t(`filter.${p}`) }))}
      />
      <div className="flex flex-wrap items-end gap-3">
        {preset === 'custom' && (
          <>
            {dates('from')}
            {dates('to')}
          </>
        )}
        {me.branches.length > 1 && (
          <div className="w-52">
            <SelectField
              label={t('common:branch')}
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              options={[
                ...(everywhere ? [{ value: '', label: t('filter.all_branches') }] : []),
                ...me.branches.map((b) => ({ value: b.id, label: localName(b) })),
              ]}
            />
          </div>
        )}
        <div className="w-52">
          <SelectField
            label={t('filter.compare')}
            value={compare}
            onChange={(e) => setCompare(e.target.value as CompareWith)}
            options={COMPARE_WITH.map((c) => ({ value: c, label: t(`compare.${c}`) }))}
          />
        </div>
      </div>
    </div>
  )
  return { query, bar, branchId }
}
