import { type GuestBooking, reservationsApi } from '@mubinflow/contracts'
import { Link } from 'react-router'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** What a guest is told while their request waits for a yes, and when it could not be had. */
export function RequestNote({ booking }: { booking: GuestBooking }) {
  const t = useT('reservations')
  const format = useFormat()
  const venue = useApi(reservationsApi.venue, { params: { branchId: booking.branchId } })
  const phone = venue.data?.phone
  if (booking.confirmBy) {
    return (
      <div role="status" data-testid="request" className="grid gap-1 rounded-card border-2 border-warn p-3">
        <p className="text-lg font-semibold">
          {t('request.waiting', { time: format.time(booking.confirmBy) })}
        </p>
        <p>{t('request.held')}</p>
        {phone && <p>{t('guest.call', { phone })}</p>}
      </div>
    )
  }
  if (!booking.declined) return null
  return (
    <div role="status" data-testid="declined" className="grid gap-2 rounded-card border border-line p-3">
      <p className="font-semibold">{t('request.declined')}</p>
      {phone && <p>{t('guest.call', { phone })}</p>}
      <Link
        to={`/book/${booking.branchId}?party=${booking.partySize}`}
        className="inline-flex min-h-12 items-center underline"
      >
        {t('request.others')}
      </Link>
      {venue.data?.waitlist && (
        <Link to={`/book/${booking.branchId}/wait`} className="inline-flex min-h-12 items-center underline">
          {t('queue.now')}
        </Link>
      )}
    </div>
  )
}
