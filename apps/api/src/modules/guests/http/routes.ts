import {
  complaintsApi,
  familyApi,
  guestsApi,
  journeyApi,
  privacyApi,
  promisesApi,
} from '@mubinflow/contracts'
import { invalid } from '../../../platform/errors.ts'
import type { Implement } from '../../../platform/http.ts'
import { lookOnlyWhilePractising } from '../../ordering/index.ts'
import { draftState, propose, startDraft } from '../application/assistant.ts'
import { callOutcome, callsTo, startCall } from '../application/calls.ts'
import {
  campaignAudience,
  cancelCampaign,
  createCampaign,
  listCampaigns,
  saveMarketingSettings,
} from '../application/campaigns.ts'
import {
  answerQuestion,
  complaintFigures,
  complaintPeople,
  complaintSettings,
  guestQuestion,
  saveComplaintSettings,
  takeComplaint,
} from '../application/complaint-cases.ts'
import { listChildren, removeChild, saveChild, withdrawFamily } from '../application/family.ts'
import { addFeedback, handleFeedback, listFeedback } from '../application/feedback.ts'
import { rhythmSettings, saveRhythmSettings } from '../application/habits.ts'
import { journeyOverview, journeySettings, saveJourneySettings } from '../application/journey.ts'
import {
  adjustLoyalty,
  listRewards,
  loyaltyFor,
  loyaltyHistory,
  loyaltyLiability,
  loyaltySettings,
  saveLoyaltySettings,
  saveReward,
} from '../application/loyalty.ts'
import {
  eraseGuest,
  exportPerson,
  findDuplicates,
  mergeGuests,
  mergePreview,
} from '../application/privacy.ts'
import {
  createGuest,
  requireGuest,
  setAllergies,
  setMarketing,
  setStatus,
  updateGuest,
} from '../application/profiles.ts'
import { keepPromise, listPromises, makePromise, withdrawPromise } from '../application/promises.ts'
import { confirmJoin, guestFeedback, join, joinInfo, joinLinks, unsubscribe } from '../application/public.ts'
import { getProfile, listGuests, lookupGuests } from '../application/queries.ts'
import {
  privacyRecords,
  removeActivity,
  saveActivity,
  saveBreach,
  savePrivacySettings,
} from '../application/records.ts'
import { referralSummary } from '../application/referrals.ts'
import { reviewSettings, saveReviewAccount } from '../application/review-accounts.ts'
import { approveReply, askDraft, fetchReviews } from '../application/reviews.ts'
import { listSlipping, recordSlipAction, regularsToday } from '../application/rhythm.ts'
import { countAudience, listSegments, narrowTo, saveSegment } from '../application/segments.ts'
import * as subscriptions from '../application/subscriptions.ts'
import { exportGuests, importGuests } from '../application/transfer.ts'
import { balance, issue, listValue } from '../application/value.ts'
import { askWhy, whyFigures, writeWhy } from '../application/why-left.ts'

const ok = { ok: true as const }

export function guestsRoutes(implement: Implement): void {
  implement(privacyApi.records, (ctx) => privacyRecords(ctx))
  implement(privacyApi.saveSettings, async (ctx, { body }) => {
    await savePrivacySettings(ctx, body)
    return { ok: true as const }
  })
  implement(privacyApi.saveActivity, async (ctx, { params, body }) => {
    await saveActivity(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(privacyApi.removeActivity, async (ctx, { params }) => {
    await removeActivity(ctx, params.id)
    return { ok: true as const }
  })
  implement(privacyApi.saveBreach, async (ctx, { params, body }) => {
    await saveBreach(ctx, params.id, body)
    return { ok: true as const }
  })
  implement(privacyApi.calls, (ctx, { params }) => callsTo(ctx, params.id))
  implement(privacyApi.startCall, (ctx, { params }) => startCall(ctx, params.id))
  implement(privacyApi.callOutcome, async (ctx, { params, body }) => {
    await callOutcome(ctx, params.id, body.answered)
    return { ok: true as const }
  })
  implement(guestsApi.list, async (ctx, { query }) => {
    const { segment, segmentId, q, cursor, ...rest } = query
    const audience = segment ? { ready: segment } : segmentId ? { segmentId } : null
    const narrow = audience ? await narrowTo(ctx, audience) : <T>(x: T) => x
    return listGuests(ctx, { ...rest, ...(q ? { q } : {}), ...(cursor ? { cursor } : {}) }, narrow)
  })
  implement(guestsApi.lookup, (ctx, { query }) => lookupGuests(ctx, query.q))
  implement(guestsApi.slipping, (ctx, { query }) => listSlipping(ctx, query.show))
  implement(guestsApi.recordSlipAction, async (ctx, { params, body }) => {
    await recordSlipAction(ctx, params.id, body)
    return ok
  })
  implement(guestsApi.rhythmSettings, (ctx) => rhythmSettings(ctx))
  implement(guestsApi.saveRhythmSettings, async (ctx, { body }) => {
    await saveRhythmSettings(ctx, body)
    return ok
  })
  implement(guestsApi.today, (ctx) => regularsToday(ctx))
  implement(guestsApi.duplicates, (ctx) => findDuplicates(ctx))
  implement(guestsApi.mergePreview, (ctx, { query }) => mergePreview(ctx, query))
  implement(guestsApi.merge, async (ctx, { body }) => {
    await mergeGuests(ctx, body)
    return ok
  })
  implement(guestsApi.importRows, (ctx, { body }) => importGuests(ctx, body))
  implement(guestsApi.exportList, (ctx) => exportGuests(ctx))
  implement(guestsApi.joinLinks, (ctx) => joinLinks(ctx))

  implement(guestsApi.loyaltySetup, async (ctx) => ({
    settings: await loyaltySettings(ctx),
    rewards: await listRewards(ctx),
    liability: await loyaltyLiability(ctx),
    referrals: await referralSummary(ctx),
  }))
  implement(guestsApi.saveLoyaltySettings, async (ctx, { body }) => {
    await saveLoyaltySettings(ctx, body)
    return ok
  })
  implement(guestsApi.saveReward, async (ctx, { params, body }) => {
    await saveReward(ctx, params.id, body)
    return ok
  })

  implement(guestsApi.listValue, (ctx, { query }) => listValue(ctx, query.guestId))
  // From the back office a card is only ever given away. One that is paid for is sold at the till.
  lookOnlyWhilePractising(implement)(guestsApi.issueValue, (ctx, { body }) => {
    // A pass is always sold: one given for nothing could leave a bill that nobody can close.
    if (body.paidFils || body.kind === 'pass') {
      throw invalid('sell_at_till', 'Sell it at the till, where the money is taken')
    }
    return issue(ctx, { ...body, paidFils: 0 })
  })
  implement(guestsApi.checkValue, async (ctx, { body }) => {
    const found = await balance(ctx, body)
    return {
      kind: found.kind,
      balance: found.balance,
      expiresOn: found.expiresOn,
      expired: found.expired,
      label: found.label,
    }
  })

  implement(guestsApi.segments, (ctx) => listSegments(ctx))
  implement(guestsApi.countSegment, (ctx, { body }) => countAudience(ctx, body))
  implement(guestsApi.saveSegment, async (ctx, { params, body }) => {
    await saveSegment(ctx, params.id, body)
    return ok
  })
  implement(guestsApi.campaigns, (ctx) => listCampaigns(ctx))
  implement(guestsApi.assistantPropose, (ctx, { body }) => propose(ctx, body))
  implement(guestsApi.assistantDraft, (ctx, { body }) => startDraft(ctx, body))
  implement(guestsApi.assistantDraftState, (ctx, { params }) => draftState(ctx, params.id))
  implement(guestsApi.createCampaign, (ctx, { body }) => createCampaign(ctx, body))
  implement(guestsApi.cancelCampaign, async (ctx, { params }) => {
    await cancelCampaign(ctx, params.id)
    return ok
  })
  implement(guestsApi.campaignAudience, (ctx, { params }) => campaignAudience(ctx, params.id))
  implement(guestsApi.saveMarketingSettings, async (ctx, { body }) => {
    await saveMarketingSettings(ctx, body)
    return ok
  })

  implement(guestsApi.feedback, (ctx, { query }) => listFeedback(ctx, query.show))
  implement(journeyApi.overview, (ctx) => journeyOverview(ctx))
  implement(journeyApi.settings, (ctx) => journeySettings(ctx))
  implement(journeyApi.saveSettings, async (ctx, { body }) => {
    await saveJourneySettings(ctx, body)
    return ok
  })
  implement(promisesApi.list, (ctx, { query }) => listPromises(ctx, query))
  implement(promisesApi.make, (ctx, { body }) => makePromise(ctx, body))
  implement(promisesApi.keep, async (ctx, { params }) => {
    await keepPromise(ctx, params.id)
    return ok
  })
  implement(promisesApi.withdraw, async (ctx, { params, body }) => {
    await withdrawPromise(ctx, params.id, body.reason)
    return ok
  })
  implement(complaintsApi.askWhy, async (ctx, { params }) => {
    await askWhy(ctx, params.id)
    return ok
  })
  implement(complaintsApi.writeWhy, async (ctx, { params, body }) => {
    await writeWhy(ctx, params.id, body)
    return ok
  })
  implement(complaintsApi.whyFigures, (ctx) => whyFigures(ctx))
  implement(complaintsApi.people, (ctx) => complaintPeople(ctx))
  implement(complaintsApi.figures, (ctx) => complaintFigures(ctx))
  implement(complaintsApi.settings, (ctx) => complaintSettings(ctx))
  implement(complaintsApi.saveSettings, async (ctx, { body }) => {
    await saveComplaintSettings(ctx, body)
    return ok
  })
  implement(complaintsApi.take, async (ctx, { params, body }) => {
    await takeComplaint(ctx, params.id, body)
    return ok
  })
  implement.public(complaintsApi.question, (ctx, { params }) => guestQuestion(ctx, params.token))
  implement.public(complaintsApi.answer, async (ctx, { params, body }) => {
    await answerQuestion(ctx, params.token, body)
    return ok
  })
  implement(guestsApi.reviewSettings, (ctx) => reviewSettings(ctx))
  implement(guestsApi.saveReviewAccount, async (ctx, { body }) => {
    await saveReviewAccount(ctx, body.provider, body.fields)
    return ok
  })
  implement(guestsApi.fetchReviews, async (ctx) => {
    await fetchReviews(ctx)
    return ok
  })
  implement(guestsApi.draftReviewReply, async (ctx, { params }) => {
    await askDraft(ctx, params.id)
    return ok
  })
  // Published for all the world to read: not while somebody practises.
  lookOnlyWhilePractising(implement)(guestsApi.replyToReview, async (ctx, { params, body }) => {
    await approveReply(ctx, params.id, body.text)
    return ok
  })
  implement(guestsApi.addFeedback, async (ctx, { body }) => {
    await addFeedback(ctx, { ...body, source: 'staff' })
    return ok
  })
  // Credit is money: not while somebody practises.
  lookOnlyWhilePractising(implement)(guestsApi.handleFeedback, async (ctx, { params, body }) => {
    await handleFeedback(ctx, params.id, body)
    return ok
  })

  // Addresses with an id come after the fixed ones, so that "/guests/lookup" is never read as a guest.
  implement(guestsApi.create, (ctx, { body }) => createGuest(ctx, body, 'staff'))
  implement(guestsApi.get, (ctx, { params }) => getProfile(ctx, params.id))
  implement(guestsApi.update, async (ctx, { params, body }) => {
    await updateGuest(ctx, params.id, body)
    return ok
  })
  implement(guestsApi.setAllergies, async (ctx, { params, body }) => {
    await setAllergies(ctx, params.id, body)
    return ok
  })
  implement(guestsApi.setMarketing, async (ctx, { params, body }) => {
    await setMarketing(ctx, params.id, body.channels)
    return ok
  })
  implement(guestsApi.setStatus, async (ctx, { params, body }) => {
    await setStatus(ctx, params.id, body)
    return ok
  })
  implement(familyApi.children, (ctx, { params }) => listChildren(ctx, params.id))
  implement(familyApi.save, async (ctx, { params, body }) => {
    await saveChild(ctx, params.id, params.childId, body)
    return ok
  })
  implement(familyApi.remove, async (ctx, { params }) => {
    await removeChild(ctx, params.id, params.childId)
    return ok
  })
  implement(familyApi.withdraw, async (ctx, { params }) => {
    await withdrawFamily(ctx, params.id)
    return ok
  })
  implement(guestsApi.loyalty, async (ctx, { params }) => {
    const guest = await requireGuest(ctx, params.id)
    return { state: await loyaltyFor(ctx, guest.id), history: await loyaltyHistory(ctx, guest.id) }
  })
  implement(guestsApi.adjustLoyalty, async (ctx, { params, body }) => {
    await adjustLoyalty(ctx, params.id, body)
    return ok
  })
  implement(guestsApi.privacyExport, (ctx, { params }) => exportPerson(ctx, params.id))
  implement(guestsApi.erase, async (ctx, { params }) => {
    await eraseGuest(ctx, params.id)
    return ok
  })

  implement.public(guestsApi.joinInfo, (ctx, { params }) => joinInfo(ctx, params.code))
  implement.public(guestsApi.confirmJoin, (ctx, { params, body }) => confirmJoin(ctx, params.code, body))
  implement.public(guestsApi.join, (ctx, { params, body }) => join(ctx, params.code, body))
  implement.public(guestsApi.guestFeedback, (ctx, { params, body }) => guestFeedback(ctx, params.code, body))
  implement(guestsApi.mealPlans, (ctx) => subscriptions.listMealPlans(ctx))
  implement(guestsApi.saveMealPlan, async (ctx, { params, body }) => {
    await subscriptions.saveMealPlan(ctx, params.id, body)
    return ok
  })
  implement(guestsApi.subscriptions, (ctx) => subscriptions.listSubscriptions(ctx))
  implement(guestsApi.renewalRules, (ctx) => subscriptions.renewalRules(ctx))
  implement(guestsApi.saveRenewalRules, async (ctx, { body }) => {
    await subscriptions.saveRenewalRules(ctx, body)
    return ok
  })
  implement(guestsApi.pauseRules, (ctx) => subscriptions.pauseRules(ctx))
  implement(guestsApi.savePauseRules, async (ctx, { body }) => {
    await subscriptions.savePauseRules(ctx, body)
    return ok
  })
  lookOnlyWhilePractising(implement)(guestsApi.setSubscription, async (ctx, { params, body }) => {
    await subscriptions.changeSubscription(ctx, params.id, body.action)
    return ok
  })
  implement.public(guestsApi.mySubscription, (ctx, { params }) =>
    subscriptions.mySubscription(ctx, params.token),
  )
  implement.public(guestsApi.myPlanWallet, (ctx, { params }) => subscriptions.myPlanWallet(ctx, params.token))
  implement.public(guestsApi.changeSubscription, (ctx, { params, body }) =>
    subscriptions.changeMySubscription(ctx, params.token, body.action),
  )
  implement.public(guestsApi.unsubscribe, (ctx, { params }) => unsubscribe(ctx, params.token))
}
