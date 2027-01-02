import { hotelApi } from '@mubinflow/contracts'
import { Contact, Hotel } from 'lucide-react'
import { useHasFeature } from '@/entities/account'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { LinkButton } from '@/shared/ui'
import { HOTEL } from './common.tsx'

/** The other ways a bill can be paid in special venues. Nothing shows in any other venue. */
export function PackPayActions({ checkId }: { checkId: string }) {
  const t = useT('segments')
  const { branch, can } = useSession()
  const hotel = can('segments.hotel') && branch.venueTypes.some((v) => HOTEL.includes(v))
  const canteen = can('segments.canteen') && branch.venueTypes.includes('canteen')
  if (!hotel && !canteen) return null
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {hotel && (
        <LinkButton
          to={`/pos/room/${checkId}`}
          size="lg"
          variant="secondary"
          icon={<Hotel className="size-5" aria-hidden />}
        >
          {t('room.charge_to')}
        </LinkButton>
      )}
      {canteen && (
        <LinkButton
          to={`/pos/meal/${checkId}`}
          size="lg"
          variant="secondary"
          icon={<Contact className="size-5" aria-hidden />}
        >
          {t('meal.title')}
        </LinkButton>
      )}
    </div>
  )
}

/** True where rooms are charged through the hotel's system, so the till's own button must not be offered. */
export function useHotelSystemConnected(): boolean {
  const { branch } = useSession()
  const has = useHasFeature()
  const hotel = has('hotel') && branch.venueTypes.some((v) => HOTEL.includes(v))
  const settings = useApi(hotelApi.settings, { enabled: hotel, live: ['segments'] })
  return hotel && settings.data?.connected === true
}
