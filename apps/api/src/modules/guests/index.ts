import { type AppModule, on, onArrival } from '../../platform/module.ts'
import { sendAppOffers } from './application/app-offers.ts'
import { rowsArrived } from './application/arrivals.ts'
import { prepareCampaigns } from './application/campaigns.ts'
import { followUpComplaints } from './application/complaint-cases.ts'
import { startCampaignEmails } from './application/email-campaigns.ts'
import { removeGrownUps } from './application/family.ts'
import { catchUpHabits, recordCreditNote, recordInvoice } from './application/habits.ts'
import { followNewGuests } from './application/journey.ts'
import { dailyLoyalty } from './application/loyalty.ts'
import { heardOfReservation, seenOnOrder } from './application/presence.ts'
import { forgetStaleGuests, remindBreachNotice } from './application/records.ts'
import { fetchAllReviews, sendReplies } from './application/reviews.ts'
import { findMissingRegulars } from './application/rhythm.ts'
import { expireValue } from './application/value.ts'
import { guestsRoutes } from './http/routes.ts'

/** The only file other modules may import from guests. */
export { profileIds, renameGuest } from './application/account.ts'
export { appOffersOpen, type PushAddress, subscribeApp, unsubscribeApp } from './application/app-offers.ts'
export { type DueMessage, dueMessages, markMessage } from './application/campaigns.ts'
export { lastComplaints } from './application/complaints.ts'
export { type GuestContact, guestContact, servedBefore } from './application/contact.ts'
export { deliverCampaignEmails } from './application/email-campaigns.ts'
export { eraseAllGuests } from './application/everybody.ts'
export { addFeedback } from './application/feedback.ts'
export { blockedGuests, guestForOrder } from './application/for-order.ts'
export {
  adjustLoyalty,
  cancelRedemption,
  loyaltyFor,
  loyaltyLiability,
  type Redemption,
  redeem,
} from './application/loyalty.ts'
export { eraseGuest, exportPerson } from './application/privacy.ts'
export { findOrCreateGuest, guestByPhone, setAllergies } from './application/profiles.ts'
export { joinPath } from './application/public.ts'
export { lookupGuests } from './application/queries.ts'
export {
  lapse,
  mealPlan,
  nextMonth,
  noteAsked,
  planByToken,
  planStake,
  planStanding,
  renewalRules,
  renewalsDue,
  renewed,
  startSubscription,
  subscriptionStake,
} from './application/subscriptions.ts'
export { type ImportedBefore, importGuests, takeBackImportedGuest } from './application/transfer.ts'
export {
  balance,
  bringOverGiftCard,
  cancelValue,
  codeForSale,
  giveBack,
  holdValue,
  issue,
  listValue,
  reopenValue,
  returnable,
  spend,
  takeBackGiftCard,
} from './application/value.ts'
export { expiryDay } from './domain/loyalty.ts'
export { askDue, graceOver } from './domain/subscriptions.ts'
// For the connections page: which review sites can be connected.
export { reviewCompanies } from './infrastructure/reviews/registry.ts'

export const guestsModule: AppModule = {
  name: 'guests',
  routes: guestsRoutes,
  start: async (services) => startCampaignEmails(services),
  handlers: [
    on('guests.review_reply_approved', 'guests.send_review_reply', (ctx) => sendReplies(ctx)),
    onArrival(
      [
        'guests.guest',
        'guests.habit',
        'guests.invoice_fact',
        'guests.credit_fact',
        'guests.phone',
        'guests.health',
        'guests.loyalty_entry',
        'guests.value_entry',
        'guests.promise',
        'guests.child',
      ],
      'guests.work_out_arrivals',
      (ctx, { table, ids }) => rowsArrived(ctx, table, ids),
    ),
    on('tax.invoice_issued', 'guests.habits_from_invoice', (ctx, invoice) => recordInvoice(ctx, invoice)),
    on('tax.credit_note_issued', 'guests.habits_from_credit_note', (ctx, note) =>
      recordCreditNote(ctx, note),
    ),
    on('ordering.order_opened', 'guests.arrived', (ctx, order, event) =>
      seenOnOrder(ctx, order, { at: event.occurredAt, left: false }),
    ),
    on('ordering.guest_attached', 'guests.attached', (ctx, order, event) =>
      seenOnOrder(ctx, order, { at: event.occurredAt, left: false }),
    ),
    on('ordering.order_closed', 'guests.left', (ctx, order, event) =>
      seenOnOrder(ctx, order, { at: event.occurredAt, left: true }),
    ),
    on('ordering.order_cancelled', 'guests.order_cancelled', (ctx, order, event) =>
      seenOnOrder(ctx, order, { at: event.occurredAt, left: true }),
    ),
    on('reservations.booked', 'guests.expect', (ctx, r, event) =>
      heardOfReservation(ctx, r, 'booked', event.occurredAt),
    ),
    on('reservations.changed', 'guests.expect_changed', (ctx, r, event) =>
      heardOfReservation(ctx, r, 'booked', event.occurredAt),
    ),
    on('reservations.arrived', 'guests.expect_arrived', (ctx, r, event) =>
      heardOfReservation(ctx, r, 'arrived', event.occurredAt),
    ),
    on('reservations.cancelled', 'guests.expect_cancelled', (ctx, r, event) =>
      heardOfReservation(ctx, r, 'cancelled', event.occurredAt),
    ),
    on('reservations.no_show', 'guests.expect_no_show', (ctx, r, event) =>
      heardOfReservation(ctx, r, 'no_show', event.occurredAt),
    ),
  ],
  // All decide for the whole company from every branch's records, so they run in the cloud only.
  schedules: [
    { name: 'guests.breach_notice', every: { day: '08:15' }, each: 'company', run: remindBreachNotice },
    {
      name: 'guests.retention',
      every: { day: '03:00' },
      each: 'company',
      run: async (ctx) => {
        await forgetStaleGuests(ctx)
      },
    },
    // Company work: offers to installed apps leave from where the other campaigns do.
    { name: 'guests.app_offers', every: { minutes: 1 }, each: 'company', run: sendAppOffers },

    {
      name: 'guests.missing_regulars',
      // Late morning: after the night's sales, early enough to act the same day.
      every: { day: '09:10' },
      each: 'company',
      run: async (ctx) => {
        await findMissingRegulars(ctx)
      },
    },
    {
      name: 'guests.daily',
      every: { day: '04:40' },
      each: 'company',
      run: async (ctx) => {
        await catchUpHabits(ctx)
        await dailyLoyalty(ctx)
        await removeGrownUps(ctx)
        await expireValue(ctx)
      },
    },
    { name: 'guests.reviews', every: { minutes: 15 }, each: 'company', run: fetchAllReviews },
    // Retries what did not go the first time.
    { name: 'guests.review_replies', every: { minutes: 1 }, each: 'company', run: sendReplies },
    {
      // Late morning, inside any sensible sending hours.
      name: 'guests.journey',
      every: { day: '11:00' },
      each: 'company',
      run: async (ctx) => {
        await followNewGuests(ctx)
      },
    },
    // Deadlines and the question afterwards: on the server of the branch, so they work without the cloud.
    { name: 'guests.complaints', every: { minutes: 30 }, each: 'branch', run: followUpComplaints },
    { name: 'guests.campaigns', every: { minutes: 10 }, each: 'company', run: prepareCampaigns },
  ],
}
