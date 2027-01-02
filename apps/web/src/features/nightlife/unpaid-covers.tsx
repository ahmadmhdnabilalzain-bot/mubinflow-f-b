import { nightlifeApi } from '@mubinflow/contracts'
import { useHasFeature } from '@/entities/account'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { LinkButton } from '@/shared/ui'

/** On the shift screen: covers not paid for people who were let in, so the till is not closed over them. */
export function UnpaidCovers() {
  const t = useT('nightlife')
  const format = useFormat()
  const has = useHasFeature()
  const { can } = useSession()
  const board = useApi(nightlifeApi.doorBoard, {
    live: ['nightlife'],
    enabled: has('nightlife') && can('nightlife.door'),
  })
  const unpaid = (board.data?.unpaid ?? []).filter((u) => u.letIn)
  if (unpaid.length === 0) return null
  return (
    <div className="grid gap-2 rounded-card border border-warn bg-warn-soft p-4" role="alert">
      <h2 className="font-semibold">
        {t('unpaid.title', { amount: format.money(unpaid.reduce((s, u) => s + u.amountFils, 0)) })}
      </h2>
      <ul className="text-sm">
        {unpaid.map((u) => (
          <li key={u.checkId}>
            {u.name} · <span className="num">{format.money(u.amountFils)}</span>
          </li>
        ))}
      </ul>
      <LinkButton size="lg" variant="secondary" to="/pos/door">
        {t('unpaid.open')}
      </LinkButton>
    </div>
  )
}
