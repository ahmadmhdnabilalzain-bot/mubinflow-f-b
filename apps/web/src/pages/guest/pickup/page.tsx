import { orderingApi } from '@mubinflow/contracts'
import { Link } from 'react-router'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { ErrorState, Loading } from '@/shared/ui'

/** The screen guests watch for their number. It runs on a paired customer display. */
export default function PickupPage() {
  const t = useT('ordering')
  const board = useApi(orderingApi.pickup, { live: ['ordering'] })
  if (board.error?.status === 401) {
    return (
      <main className="grid min-h-dvh place-items-center p-6 text-center">
        <div className="grid gap-4">
          <h1 className="text-2xl font-semibold">{t('pickup.title')}</h1>
          <p>{t('pickup.connect')}</p>
          <Link to="/device" className="font-medium text-brand underline underline-offset-4">
            {t('pickup.connect_action')}
          </Link>
        </div>
      </main>
    )
  }
  if (!board.data) {
    return board.error ? <ErrorState error={board.error} onRetry={() => board.refetch()} /> : <Loading />
  }
  return (
    <main data-theme="night" className="grid min-h-dvh grid-rows-[auto_1fr] bg-canvas p-4 text-ink sm:p-8">
      <h1 className="pb-4 text-2xl font-semibold">{t('pickup.title')}</h1>
      <div className="grid content-start gap-6 md:grid-cols-2">
        <Numbers title={t('pickup.preparing')} numbers={board.data.preparing} />
        <Numbers title={t('pickup.ready')} numbers={board.data.ready} ready />
      </div>
    </main>
  )
}

function Numbers({ title, numbers, ready }: { title: string; numbers: number[]; ready?: boolean }) {
  return (
    <section aria-label={title}>
      <h2 className={ready ? 'mb-3 text-3xl font-semibold text-good' : 'mb-3 text-3xl font-semibold'}>
        {title}
      </h2>
      <ul className="flex flex-wrap gap-3" aria-live="polite">
        {numbers.map((n) => (
          <li
            key={n}
            className={`min-w-28 rounded-card border-2 px-4 py-3 text-center text-6xl font-bold num ${ready ? 'border-good bg-good-soft' : 'border-line bg-surface'}`}
          >
            {n}
          </li>
        ))}
      </ul>
    </section>
  )
}
