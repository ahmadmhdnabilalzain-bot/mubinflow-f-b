import { channelsApi } from '@mubinflow/contracts'
import { Phone } from 'lucide-react'
import { useParams } from 'react-router'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, Loading } from '@/shared/ui'

export default function TrackPage() {
  const t = useT('channels')
  const format = useFormat()
  const { token = '' } = useParams()
  const delivery = useApi(channelsApi.track, { params: { token }, every: 20_000 })
  const d = delivery.data
  return (
    <main className="mx-auto grid max-w-md gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">{t('track.title')}</h1>
      {delivery.error ? (
        <EmptyState title={t('track.gone')} />
      ) : !d ? (
        <Loading />
      ) : (
        <section aria-live="polite" className="grid gap-3 rounded-card border border-line bg-surface p-6">
          <p className="text-ink-soft">
            {d.restaurant} · {t('track.order', { number: d.orderNumber })}
          </p>
          <p className="text-xl font-semibold">{t(`track.state.${d.state}`)}</p>
          {d.outAt && d.state === 'out' && <p className="num text-ink-soft">{format.time(d.outAt)}</p>}
          {d.driverName && <p>{t('track.driver', { name: d.driverName })}</p>}
          {d.driverPhone && (
            <a
              href={`tel:${d.driverPhone}`}
              className="inline-flex min-h-14 items-center justify-center gap-2 rounded-control border border-line font-medium"
            >
              <Phone className="size-5" aria-hidden />
              {t('track.call')}
            </a>
          )}
        </section>
      )}
    </main>
  )
}
