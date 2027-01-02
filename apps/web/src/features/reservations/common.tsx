import type { Reservation, ReservationStatus } from '@mubinflow/contracts'
import { useT } from '@/shared/i18n'
import { Badge } from '@/shared/ui'

/** The clock time in the UAE, as "19:30". */
export const clock = (iso: string) => new Date(Date.parse(iso) + 4 * 3_600_000).toISOString().slice(11, 16)

export const LIVE = ['reservations', 'floor', 'payments']

/** The server keeps a stand-in name for a walk-in who gave none. Shown in the reader's language. */
export const shownName = (r: Reservation, walkIn: string) =>
  r.source === 'walk_in' && (r.name === 'Walk-in' || r.name === 'بدون حجز') ? walkIn : r.name

const TONES: Record<ReservationStatus, 'neutral' | 'good' | 'warn' | 'info'> = {
  waiting: 'warn',
  ready: 'info',
  booked: 'neutral',
  arrived: 'warn',
  seated: 'good',
  left: 'neutral',
  cancelled: 'neutral',
  no_show: 'warn',
}

/** Booked, past the time and not here yet. */
export const isLate = (r: Reservation, now: string, graceMinutes: number) =>
  r.status === 'booked' &&
  (r.lateMinutes !== null || Date.parse(now) > Date.parse(r.at) + graceMinutes * 60_000)

export function StatusBadge({ reservation, late }: { reservation: Reservation; late: boolean }) {
  const t = useT('reservations')
  if (late) return <Badge tone="warn">{t('status.late')}</Badge>
  if (reservation.confirmBy) return <Badge tone="warn">{t('request.badge')}</Badge>
  return <Badge tone={TONES[reservation.status]}>{t(`status.${reservation.status}`)}</Badge>
}

/** The one thing a host most likely does next. */
export function nextAction(r: Reservation): 'arrive' | 'seat' | 'finish' | 'ready' | null {
  if (r.status === 'booked') return 'arrive'
  if (r.status === 'arrived' || r.status === 'ready') return 'seat'
  if (r.status === 'waiting') return 'ready'
  if (r.status === 'seated') return 'finish'
  return null
}
