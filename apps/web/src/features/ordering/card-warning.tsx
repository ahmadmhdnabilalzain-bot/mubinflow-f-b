import { guestOrderingApi } from '@mubinflow/contracts'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'

/**
 * Said wherever a switch is changed: which printed table cards now promise something a phone cannot do, or leave
 * out what it can, and that a chosen way of paying is not switched on.
 */
export function CardWarning() {
  const t = useT('ordering')
  const { branch } = useSession()
  const cards = useApi(guestOrderingApi.tableCards, { live: ['ordering', 'payments'], enabled: !!branch })
  const outdated = cards.data?.cards.filter((c) => c.outdated) ?? []
  if (!cards.data?.payOff && outdated.length === 0) return null
  return (
    <section
      aria-label={t('cards.title')}
      className="mb-4 grid gap-2 rounded-card border-2 border-warn bg-warn-soft p-4 print:hidden"
    >
      {outdated.length > 0 && (
        <p className="font-semibold">
          {t('cards.outdated', { tables: outdated.map((c) => c.name).join(t('list_comma')) })}{' '}
          <Link to="/print/table-cards" className="underline">
            {t('cards.print')}
          </Link>
        </p>
      )}
      {cards.data?.payOff && <p>{t('cards.pay_off')}</p>}
    </section>
  )
}
