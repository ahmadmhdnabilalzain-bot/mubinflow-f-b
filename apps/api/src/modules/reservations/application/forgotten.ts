/**
 * What of a booking says who it was. One list for both ways of forgetting somebody, by their asking and by age,
 * so that a field added to bookings cannot be cleared by one and kept by the other.
 */
export const WITHOUT_THE_PERSON = {
  guestId: null,
  name: '—',
  phone: null,
  email: null,
  venueNote: null,
  notes: null,
  allergies: [] as string[],
  needs: [] as string[],
  marketingConsent: false,
}
