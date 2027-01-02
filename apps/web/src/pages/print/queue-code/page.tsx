import { reservationsApi } from '@mubinflow/contracts'
import { ArrowLeft, Printer } from 'lucide-react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import ar from '@/shared/i18n/locales/reservations/ar.json'
import en from '@/shared/i18n/locales/reservations/en.json'
import { Button, QrCode, QueryView } from '@/shared/ui'

/** A sheet for the door: the queue code with its words in both languages. */
export default function QueueCodePage() {
  const t = useT('reservations')
  const { branch } = useSession()
  const rules = useApi(reservationsApi.getRules)
  return (
    <main className="text-black">
      <style>{'@page { size: A4; margin: 0 }'}</style>
      <QueryView query={rules}>
        {({ bookingUrl }) => (
          <>
            <div
              data-no-print
              className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 p-4"
            >
              <Link to="/settings/bookings" className="inline-flex min-h-11 items-center gap-2 underline">
                <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />
                {t('rules.title')}
              </Link>
              <Button onClick={() => window.print()}>
                <Printer className="size-4" aria-hidden />
                {t('rules.waitlist_print')}
              </Button>
            </div>
            <section
              data-testid="queue-sheet"
              className="mx-auto grid max-w-3xl justify-items-center gap-6 bg-white p-10 text-center"
            >
              <p className="text-2xl font-semibold">
                <bdi>{branch.name}</bdi>
              </p>
              <p dir="rtl" lang="ar" className="text-3xl font-semibold">
                {ar['queue.scan']}
              </p>
              <p dir="ltr" lang="en" className="text-3xl font-semibold">
                {en['queue.scan']}
              </p>
              <QrCode value={`${bookingUrl}/wait`} className="size-96" />
              <p dir="ltr" className="break-all">{`${bookingUrl}/wait`}</p>
            </section>
          </>
        )}
      </QueryView>
    </main>
  )
}
