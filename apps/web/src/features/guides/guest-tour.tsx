import { guestOrderingApi, type VenueType } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Card } from '@/shared/ui'

const NIGHT: readonly VenueType[] = ['nightclub', 'lounge', 'bar']

/** The guest's side of the same venue, in the order a guest meets it. Each opens in a new tab. */
export function GuestTour() {
  const t = useT('guides')
  const { branch, can } = useSession()
  const shop = useApi(guestOrderingApi.getShop, { enabled: can('ordering.setup') })
  if (!can('reservations.view')) return null
  const is = (types: readonly VenueType[]) => branch.venueTypes.some((v) => types.includes(v))
  const steps = [
    { key: 'book', to: `/book/${branch.id}` },
    { key: 'wait', to: `/book/${branch.id}/wait` },
    ...(is(['beach_club']) ? [{ key: 'beach', to: `/beach-book/${branch.id}` }] : []),
    ...(is(NIGHT) ? [{ key: 'events', to: `/events/${branch.id}` }] : []),
    ...(shop.data?.enabled ? [{ key: 'shop', to: shop.data.url }] : []),
    { key: 'gift', to: `/gift-card/${branch.id}` },
  ]
  return (
    <Card title={t('guest.title')}>
      <ol className="grid gap-3">
        {steps.map((step, i) => (
          <li key={step.key} className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-56 flex-1">
              <p className="font-semibold">
                {i + 1}. {t(`guest.${step.key}`)}
              </p>
              <p className="text-sm text-ink-soft">{t(`guest.${step.key}_body`)}</p>
            </div>
            <a
              className="min-h-11 py-2 font-medium underline"
              href={step.to}
              target="_blank"
              rel="noreferrer"
            >
              {t('open')}
              <span className="sr-only"> {t(`guest.${step.key}`)}</span>
            </a>
          </li>
        ))}
      </ol>
    </Card>
  )
}
