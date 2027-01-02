import { DepositRule, type Reservation } from '@mubinflow/contracts'
import type { Selectable } from 'kysely'
import type { ReservationsReservation } from '../../../platform/db-types.ts'
import type { SpendTerms } from '../domain/spend.ts'

export type Row = Selectable<ReservationsReservation>

export const termsOf = (r: Pick<Row, 'depositTerms'>): DepositRule | null =>
  r.depositTerms ? DepositRule.parse(r.depositTerms) : null

export const spendOf = (r: Pick<Row, 'spendTerms'>): SpendTerms | null =>
  (r.spendTerms as SpendTerms | null) ?? null

/** How long before arriving a cancellation still costs nothing, by what this party agreed. */
export const lateHours = (r: Pick<Row, 'spendTerms' | 'depositTerms'>): number | undefined =>
  spendOf(r)?.lateCancelHours ?? termsOf(r)?.lateCancelHours

export const toReservation = (
  r: Row,
  about: { depositPaidFils?: number | undefined; blocked?: boolean } = {},
): Reservation => ({
  id: r.id,
  businessDay: r.businessDay,
  at: r.startsAt,
  durationMinutes: r.durationMinutes,
  partySize: r.partySize,
  tableIds: r.tableIds,
  status: r.status as Reservation['status'],
  source: r.source as Reservation['source'],
  channelName: r.channelName,
  name: r.name,
  phone: r.phone,
  email: r.email,
  language: r.language as Reservation['language'],
  guestId: r.guestId,
  notes: r.notes,
  allergies: r.allergies as Reservation['allergies'],
  occasion: r.occasion as Reservation['occasion'],
  highChairs: r.highChairs,
  needs: r.needs as Reservation['needs'],
  seating: r.seating as Reservation['seating'],
  smoking: r.smoking,
  marketingConsent: r.marketingConsent,
  depositFils: r.depositFils,
  depositPaidFils: about.depositPaidFils ?? 0,
  blocked: about.blocked ?? false,
  noShowFeeFils: r.noShowFeeFils,
  overbooked: r.overbooked,
  minSpendFils: Number(r.minSpendFils),
  aheadFils: Number(r.aheadFils),
  ahead: r.aheadOrderId !== null,
  confirmBy: r.confirmBy,
  blind: r.blind,
  chosenByGuest: r.chosenByGuest,
  payBy: r.payBy,
  allergyConsent: r.source === 'web' ? r.allergies.length > 0 : r.allergyConsentAt !== null,
  lateMinutes: r.lateMinutes,
  quotedMinutes: r.quotedMinutes,
  cancelReason: r.cancelReason,
  createdAt: new Date(r.createdAt).toISOString(),
  arrivedAt: r.arrivedAt,
  seatedAt: r.seatedAt,
  leftAt: r.leftAt,
})

/** What the events of this module carry. The inbox writes its messages from this. */
export const toEvent = (r: Row) => ({
  reservationId: r.id,
  guestId: r.guestId,
  name: r.name,
  phone: r.phone,
  language: r.language as Reservation['language'],
  at: r.startsAt,
  partySize: r.partySize,
  tableIds: r.tableIds,
  source: r.source as Reservation['source'],
  allergies: r.allergies as Reservation['allergies'],
  notes: r.notes,
  occasion: r.occasion as Reservation['occasion'],
})
