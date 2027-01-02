/**
 * What a booking knows about the party, added to what the order already says. Nothing is ever taken away: a
 * warning too many is better than one too few, and the same news twice is written once.
 */
/** Written in both languages: the waiter and the kitchen may each read another one. */
const OCCASIONS: Record<string, string> = {
  birthday: 'Birthday · عيد ميلاد',
  anniversary: 'Anniversary · ذكرى سنوية',
  business: 'Business meal · وجبة عمل',
}

export function withBookingNotes(
  order: { allergies: readonly string[]; note: string | null },
  booking: {
    allergies?: readonly string[] | undefined
    notes?: string | null | undefined
    occasion?: string | null | undefined
  },
): { allergies: string[]; note: string | null } {
  const lines = order.note?.split('\n') ?? []
  // Each line once, however often the booking is heard of.
  const added = [OCCASIONS[booking.occasion ?? ''], booking.notes?.trim()].filter(
    (line): line is string => Boolean(line) && !lines.includes(line as string),
  )
  return {
    allergies: [...new Set([...order.allergies, ...(booking.allergies ?? [])])],
    note: added.length ? [...lines, ...added].join('\n') : order.note,
  }
}
