import { COMPARE_WITH, type CompareWith, type InsightQuery } from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'
import { useSearchParams } from 'react-router'
import { MissingBranches, OneBranchHere, useReach } from '@/entities/reach'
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
export function useReportFilter(permission = 'insights.view', { comparable = true } = {}) {
  const t = useT('insights')
  const localName = useLocalName()
  const { me, branch } = useSession()
  const everywhere = me.permissions.includes(permission)
  // At one in the morning a venue that closes at five is still in yesterday's business.
  const today = businessDay(new Date(), branch.closingHour)
  // Kept in the address: it stays when another report is chosen, and a link such as a scheduled report's opens on
  // the days it was about.
  const [search, setSearch] = useSearchParams()
  const asked = { from: search.get('from') ?? '', to: search.get('to') ?? '' }
  const linked = ISO_DATE.test(asked.from) && ISO_DATE.test(asked.to)
  const keep = (changes: Record<string, string>) =>
    setSearch(
      (before) => {
        const next = new URLSearchParams(before)
        for (const [key, value] of Object.entries(changes)) next.set(key, value)
        return next
      },
      { replace: true },
    )
  const named = PRESETS.find((p) => p === search.get('period'))
  const preset: Preset = named ?? (linked ? 'custom' : 'week')
  const custom = linked ? asked : rangeOf('week', today)
  // A venue's own server has one branch to show, and no other to choose.
  const here = useReach()?.here
  const branchId = here ?? search.get('branchId') ?? (everywhere ? '' : branch.id)
  const compare = COMPARE_WITH.find((c) => c === search.get('compare')) ?? 'none'
  // Other dates start from the days on the screen, not from nowhere.
  const setPreset = (next: Preset) =>
    keep(
      next === 'custom'
        ? { period: next, ...(preset === 'custom' ? custom : rangeOf(preset, today)) }
        : { period: next },
    )
  const setCustom = (next: { from: string; to: string }) => keep({ period: 'custom', ...next })
  const setBranchId = (next: string) => keep({ branchId: next })
  const setCompare = (next: CompareWith) => keep({ compare: next })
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
    <div className="mb-5 grid gap-3">
      <OneBranchHere />
      <MissingBranches to={range.to} {...(branchId ? { branchId } : {})} />
      <div className="grid gap-3" data-no-print>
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
          {me.branches.length > 1 && !here && (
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
          {comparable && (
            <div className="w-52">
              <SelectField
                label={t('filter.compare')}
                value={compare}
                onChange={(e) => setCompare(e.target.value as CompareWith)}
                options={COMPARE_WITH.map((c) => ({ value: c, label: t(`compare.${c}`) }))}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
  return { query, bar, branchId }
}
