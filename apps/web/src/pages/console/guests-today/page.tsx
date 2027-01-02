import { guestsApi, type TodayGuest } from '@mubinflow/contracts'
import { Link } from 'react-router'
import { Family } from '@/features/guests/family'
import { Names, Needs } from '@/features/guests/parts'
import { Owed } from '@/features/guests/promises'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Card, EmptyState, PageHeader, PrintButton, QueryView } from '@/shared/ui'

export default function GuestsTodayPage() {
  const t = useT('guests')
  const today = useApi(guestsApi.today, { live: ['guests'] })
  return (
    <>
      <PageHeader title={t('today.title')} intro={t('today.intro')} actions={<PrintButton />} />
      <QueryView query={today}>
        {(guests) =>
          guests.length === 0 ? (
            <EmptyState title={t('today.none')} body={t('today.none_body')} />
          ) : (
            <div className="grid gap-5 lg:grid-cols-3">
              {(['here', 'booked', 'usual'] as const).map((why) => {
                const group = guests.filter((g) => g.why === why)
                return (
                  <Card key={why} title={`${t(`today.${why}`)} (${group.length})`}>
                    <ul>
                      {group.map((g) => (
                        <Row key={g.guestId} guest={g} />
                      ))}
                    </ul>
                  </Card>
                )
              })}
            </div>
          )
        }
      </QueryView>
    </>
  )
}

function Row({ guest }: { guest: TodayGuest }) {
  const t = useT('guests')
  const format = useFormat()
  const time = guest.at
    ? format.time(guest.at)
    : guest.usualHour === null
      ? null
      : t('today.around', {
          time: format.time(`2026-01-04T${String(guest.usualHour).padStart(2, '0')}:00:00+04:00`),
        })
  return (
    <li className="grid gap-1 border-b border-line py-3 last:border-0">
      <p className="flex flex-wrap items-center gap-2">
        <Link to={`/guests/${guest.guestId}`} className="font-semibold hover:underline">
          {guest.name}
        </Link>
        <span className="num text-sm text-ink-soft">{guest.regularNumber}</span>
        {guest.vip && <Badge tone="info">{t('badge.vip')}</Badge>}
        {guest.blocked && <Badge tone="danger">{t('badge.blocked')}</Badge>}
      </p>
      <p className="text-sm text-ink-soft">
        {[
          ...guest.tables.map((name) => t('today.table', { name })),
          time,
          t('find.visits', { count: guest.visits }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <Needs allergies={guest.allergies} avoids={guest.avoids} />
      <Family kids={guest.children} />
      <Owed promises={guest.promises} size="sm" />
      {guest.usual.length > 0 && (
        <p className="text-sm">
          {t('today.usually', { items: '' })}
          <Names items={guest.usual} />
        </p>
      )}
      {guest.note && <p className="text-sm">{guest.note}</p>}
    </li>
  )
}
