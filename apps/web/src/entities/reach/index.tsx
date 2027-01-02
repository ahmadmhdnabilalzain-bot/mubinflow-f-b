import { insightsApi, type Reach } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/**
 * How far the figures on a screen reach: which branches have not been heard from, and on a venue's own server the one
 * branch it holds.
 */
export function useReach(): Reach | undefined {
  const { can } = useSession()
  return useApi(insightsApi.reach, { enabled: can('insights.view'), live: ['sync'], every: 60_000 }).data
}

/** Says which branch is missing from the figures and since when. Left out for a period that ends before that. */
export function MissingBranches({ to, branchId }: { to?: string; branchId?: string }) {
  const t = useT('insights')
  const localName = useLocalName()
  const format = useFormat()
  const { me } = useSession()
  const missing = (useReach()?.missing ?? []).filter((m) => {
    const closingHour = me.branches.find((b) => b.id === m.branchId)?.closingHour ?? 0
    return (
      (!branchId || m.branchId === branchId) && (!to || businessDay(new Date(m.since), closingHour) <= to)
    )
  })
  if (missing.length === 0) return null
  return (
    <ul
      className="mb-4 grid gap-1 rounded-card border border-line bg-surface p-4"
      data-testid="missing-branches"
    >
      {missing.map((m) => (
        <li key={m.branchId} className="font-medium">
          {t('reach.missing', { branch: localName(m), since: format.dateTime(m.since) })}
        </li>
      ))}
    </ul>
  )
}

/** On a venue's own server: which branch the figures are, and where the others are seen. */
export function OneBranchHere() {
  const t = useT('insights')
  const localName = useLocalName()
  const { me } = useSession()
  const reach = useReach()
  const branch = me.branches.find((b) => b.id === reach?.here)
  if (!branch || me.branches.length < 2) return null
  return (
    <p className="text-sm text-ink-soft" data-testid="one-branch">
      {t('reach.one_branch', { branch: localName(branch), url: reach?.cloudUrl ?? '' })}
    </p>
  )
}
