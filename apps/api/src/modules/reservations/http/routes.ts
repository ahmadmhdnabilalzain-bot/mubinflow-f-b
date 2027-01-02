import { reservationsApi as api } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { bookingShortfall, bookingSpend } from '../../nightlife/index.ts'
import { aheadOfBooking, cannotServe, idSeen } from '../application/ahead.ts'
import {
  addToWaitlist,
  availability,
  book,
  change,
  quoteWait,
  setStatus,
  walkIn,
} from '../application/booking.ts'
import { briefing } from '../application/briefing.ts'
import { listChannels, practiceBooking, replaceChannelSecret, saveChannel } from '../application/channels.ts'
import { hostDay, report } from '../application/host.ts'
import { occasionList, tickTask } from '../application/occasion.ts'
import {
  manageLink,
  myAllergies,
  myBooking,
  myCancel,
  myChange,
  myDeposit,
  myOrderAhead,
  myOrderSend,
  myOrderTime,
  myWallet,
  onlineBook,
  onlineCalendar,
  onlineFull,
  onlineHold,
  onlinePhoneCode,
  onlinePlan,
  onlineTimes,
  onlineWait,
  onlineWant,
  venue,
} from '../application/public.ts'
import { confirmRequest } from '../application/requests.ts'
import { getRules, saveRules } from '../application/rules.ts'

export function reservationsRoutes(implement: Implement): void {
  implement(api.briefing, (ctx) => briefing(ctx))
  implement(api.day, (ctx, { query }) => hostDay(ctx, query.date))
  implement(api.availability, (ctx, { query }) =>
    availability(ctx, { ...query, smoking: query.smoking === 'true' }),
  )
  implement(api.waitQuote, (ctx, { query }) => quoteWait(ctx, query.partySize))
  implement(api.book, (ctx, { body }) => book(ctx, body))
  implement(api.overbook, (ctx, { body }) =>
    'book' in body
      ? book(ctx, body.book, { force: true })
      : change(ctx, body.reservationId, body.change, { force: true }),
  )
  implement(api.change, (ctx, { params, body }) => change(ctx, params.id, body))
  implement(api.occasionList, (ctx, { params }) => occasionList(ctx, params.id))
  implement(api.occasionTick, (ctx, { params, body }) => tickTask(ctx, params.id, body.task, body.done))
  implement(api.confirmRequest, (ctx, { params, body }) => confirmRequest(ctx, params.id, body.yes))
  implement(api.setStatus, (ctx, { params, body }) => setStatus(ctx, params.id, body))
  implement(api.guestLink, async (ctx, { params }) => ({ url: await manageLink(ctx, params.id) }))
  implement(api.walkIn, (ctx, { body }) => walkIn(ctx, body))
  implement(api.addToWaitlist, (ctx, { body }) => addToWaitlist(ctx, body))
  implement(api.aheadOfBooking, (ctx, { params }) => aheadOfBooking(ctx, params.id))
  implement(api.aheadIdSeen, (ctx, { params, body }) => idSeen(ctx, params.id, body.document))
  implement(api.aheadCannotServe, (ctx, { params, body }) => cannotServe(ctx, params.id, body))
  implement(api.orderSpend, async (ctx, { params }) => ({ spend: await bookingSpend(ctx, params.id) }))
  implement(api.shortfall, (ctx, { params, body }) =>
    bookingShortfall(ctx, params.id, body.action, body.reason),
  )
  implement(api.getRules, getRules)
  implement(api.saveRules, (ctx, { body }) => saveRules(ctx, body))
  implement(api.channels, (ctx) => listChannels(ctx))
  implement(api.saveChannel, (ctx, { params, body }) => saveChannel(ctx, params.id, body))
  implement(api.newChannelSecret, (ctx, { params }) => replaceChannelSecret(ctx, params.id))
  implement(api.practiceBooking, (ctx, { params }) => practiceBooking(ctx, params.id))
  implement(api.report, (ctx, { query }) => report(ctx, query))

  implement.public(api.venue, (ctx, { params }) => venue(ctx, params.branchId))
  implement.public(api.onlineTimes, (ctx, { params, query }) => onlineTimes(ctx, params.branchId, query))
  implement.public(api.onlineDays, (ctx, { params, query }) => onlineCalendar(ctx, params.branchId, query))
  implement.public(api.onlinePlan, (ctx, { params, query }) => onlinePlan(ctx, params.branchId, query))
  implement.public(api.onlineHold, (ctx, { params, body }) => onlineHold(ctx, params.branchId, body))
  implement.public(api.onlinePhoneCode, (ctx, { params, body }) =>
    onlinePhoneCode(ctx, params.branchId, body),
  )
  implement.public(api.onlineBook, (ctx, { params, body }) => onlineBook(ctx, params.branchId, body))
  implement.public(api.myBooking, (ctx, { params }) => myBooking(ctx, params.token))
  implement.public(api.myChange, (ctx, { params, body }) => myChange(ctx, params.token, body))
  implement.public(api.myAllergies, (ctx, { params, body }) => myAllergies(ctx, params.token, body))
  implement.public(api.myOrderAhead, (ctx, { params }) => myOrderAhead(ctx, params.token))
  implement.public(api.myOrderSend, (ctx, { params, body }) => myOrderSend(ctx, params.token, body))
  implement.public(api.myOrderTime, (ctx, { params, body }) => myOrderTime(ctx, params.token, body))
  implement.public(api.onlineWait, (ctx, { params, body }) => onlineWait(ctx, params.branchId, body))
  implement.public(api.onlineFull, (ctx, { params, query }) => onlineFull(ctx, params.branchId, query))
  implement.public(api.onlineWant, (ctx, { params, body }) => onlineWant(ctx, params.branchId, body))
  implement.public(api.myCancel, (ctx, { params, body }) => myCancel(ctx, params.token, body))
  implement.public(api.myDeposit, (ctx, { params }) => myDeposit(ctx, params.token))
  implement.public(api.myWallet, (ctx, { params }) => myWallet(ctx, params.token))
}
