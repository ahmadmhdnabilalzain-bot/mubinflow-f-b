/**
 * What a booking knows about the party, added to what the order already says. Nothing is ever taken away: a
 * warning too many is better than one too few, and the same news twice is written once.
 */
export function withBookingNotes(
  order: { allergies: readonly string[]; note: string | null },
  booking: { allergies?: readonly string[] | undefined; notes?: string | null | undefined },
): { allergies: string[]; note: string | null } {
  const note = booking.notes?.trim()
  const known = note && order.note?.split('\n').includes(note)
  return {
    allergies: [...new Set([...order.allergies, ...(booking.allergies ?? [])])],
    note: !note || known ? order.note : order.note ? `${order.note}\n${note}` : note,
  }
}
