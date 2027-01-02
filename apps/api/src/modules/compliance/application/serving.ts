import type { BodyOf, complianceApi } from '@mubinflow/contracts'
import {
  type Branch,
  type Channel,
  type IdCheck,
  type MayServe,
  type ServeKind,
  type ServeReason,
  ServingSettings,
} from '@mubinflow/contracts'
import { businessDay, isOn, localDate } from '@mubinflow/core'
import {
  displayFrom,
  type PorkStatus,
  porkStatus,
  RAMADAN_DISPLAY,
  ramadanAsks,
  SERVING,
} from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { currentBranch } from './shared.ts'

const KEY = 'compliance.serving'
const OFF_PREMISES: readonly Channel[] = ['takeaway', 'own_delivery', 'aggregator']

type AlcoholAge = (ctx: Ctx, day: string) => Promise<number>
let lowerAge: AlcoholAge | null = null

/**
 * Where an emirate may serve alcohol younger than the federal age, the module that asks the owner about it says here
 * which age the owner confirmed. Without an answer it is the federal age.
 */
export function useAlcoholAge(age: AlcoholAge): void {
  lowerAge = age
}

const alcoholAge = async (ctx: Ctx, day: string): Promise<number> =>
  lowerAge ? lowerAge(ctx, day) : SERVING.alcohol.minAge

const settingsOf = (ctx: Ctx) => ctx.setting(KEY, ServingSettings, ServingSettings.parse({}))

/**
 * Whether the branch may sell alcohol or shisha at a moment, and if not, why. The till and the ordering
 * pages ask this before adding such an item, and check the guest's age against minAge.
 */
export async function mayServe(
  ctx: Ctx,
  input: { kind: ServeKind; at?: Date; channel?: Channel | undefined },
): Promise<MayServe> {
  const { kind } = input
  const at = input.at ?? ctx.now
  const no = (reason: ServeReason): MayServe => ({ allowed: false, reason, minAge })
  const branch = await currentBranch(ctx)
  const minAge =
    kind === 'alcohol' ? await alcoholAge(ctx, businessDay(at, branch.closingHour)) : SERVING.shisha.minAge
  if (branch.emirate === 'SHJ') return no('emirate_ban')
  if (!(kind === 'alcohol' ? branch.alcoholLicensed : branch.shishaLicensed)) return no('not_licensed')
  if (input.channel && OFF_PREMISES.includes(input.channel)) return no('not_in_delivery')
  // Whether an order by phone or from the website may carry alcohol for collection is the owner's to say.
  // Unanswered means no, for both questions.
  const pickup = input.channel === 'phone' || input.channel === 'web'
  if (kind === 'alcohol' && pickup && (await settingsOf(ctx)).alcoholPickup !== 'allow') {
    return no('not_in_delivery')
  }
  const self = input.channel === 'table_qr' || input.channel === 'kiosk'
  if (kind === 'alcohol' && self && (await settingsOf(ctx)).alcoholSelfOrder !== 'allow') {
    return no('not_self_order')
  }

  // Alcohol is sold only with the licence on file and in date. A shisha permit that has run out stops sales too.
  const record = await ctx.tx
    .selectFrom('compliance.item as i')
    .innerJoin('compliance.itemRecord as r', 'r.itemId', 'i.id')
    .select('r.expiresOn')
    .where('i.branchId', '=', branch.id)
    .where('i.ruleKey', 'like', kind === 'alcohol' ? 'alcohol_licence_%' : 'shisha_permit_%')
    .where('i.applies', '=', true)
    .orderBy('r.recordedAt', 'desc')
    .orderBy('r.id', 'desc')
    .executeTakeFirst()
  if (kind === 'alcohol' && !record) return no('licence_missing')
  if (record?.expiresOn && record.expiresOn < localDate(at)) return no('licence_expired')

  const settings = await settingsOf(ctx)
  if (kind === 'alcohol') {
    if (settings.dryDays.includes(businessDay(at, branch.closingHour))) return no('dry_day')
    const window = hoursOn(settings, businessDay(at, branch.closingHour))
    if ((window.from || window.to) && !isOn(window, at)) return no('outside_hours')
    const food = { from: settings.foodFrom, to: settings.foodTo }
    if (branch.emirate === 'AUH' && (food.from || food.to) && !isOn(food, at)) return no('no_food')
  } else {
    const cafe = branch.venueTypes.some((v) => v === 'cafe' || v === 'shisha')
    if (cafe && !settings.shishaSpecialHours) {
      if (!isOn({ from: SERVING.shisha.hours.from, to: SERVING.shisha.hours.to }, at)) {
        return no('outside_hours')
      }
    }
    const { shishaFrom: from, shishaTo: to } = settings
    if ((from || to) && !isOn({ from, to }, at)) return no('outside_hours')
  }
  return { allowed: true, reason: null, minAge }
}

/** The licence's hours on a trading day: the weekday's own where it has them, and an extension granted for the date. */
function hoursOn(settings: ServingSettings, day: string): { from: string | null; to: string | null } {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  const own = settings.alcoholWeek.find((w) => w.day === weekday)
  const usual = own ?? { from: settings.alcoholFrom, to: settings.alcoholTo }
  const later = settings.alcoholExtensions.find((e) => e.date === day)
  return { from: usual.from, to: later && usual.to ? later.until : usual.to }
}

/** Whether the confirmed circular closes this Dubai nightclub on a date. */
export async function nightclubClosed(ctx: Ctx, date: string): Promise<boolean> {
  const branch = await currentBranch(ctx)
  if (!ramadanAsks(branch.emirate).includes('nightclubs_closed')) return false
  if (!branch.venueTypes.includes('nightclub')) return false
  return !!(await ramadanAt(ctx, new Date(`${date}T12:00:00+04:00`)))?.nightclubsClosed
}

/** The hours alcohol may be served in this branch on the trading day that is running. */
export async function alcoholHours(ctx: Ctx): Promise<{ from: string | null; to: string | null }> {
  const branch = await currentBranch(ctx)
  return hoursOn(await settingsOf(ctx), businessDay(ctx.now, branch.closingHour))
}

/** Whether the owner says the liquor licence covers only the areas marked for it. */
export const alcoholOnlyInLicensedArea = async (ctx: Ctx) => (await settingsOf(ctx)).alcoholLicensedAreasOnly

export async function idChecks(ctx: Ctx, period?: { from: string; to: string }): Promise<IdCheck[]> {
  let query = ctx.tx.selectFrom('compliance.idCheck').selectAll().where('branchId', '=', ctx.branch)
  if (period) {
    query = query
      .where('at', '>=', `${period.from}T00:00:00+04:00`)
      .where('at', '<=', `${period.to}T23:59:59+04:00`)
  }
  const rows = await query.orderBy('at', 'desc').orderBy('id', 'desc').limit(1000).execute()
  return rows.map(({ id, kind, outcome, document, reason, orderRef, userName, at }) => ({
    id,
    kind,
    outcome,
    document,
    reason,
    orderRef,
    userName,
    at,
  }))
}

async function displayTime(ctx: Ctx): Promise<string | null> {
  const branch = await currentBranch(ctx)
  if (!RAMADAN_DISPLAY.emirates.includes(branch.emirate)) return null
  const { iftarAt } = (await settingsOf(ctx)).ramadan ?? {}
  return iftarAt ? displayFrom(iftarAt) : null
}

export async function serving(ctx: Ctx) {
  return {
    alcohol: await mayServe(ctx, { kind: 'alcohol' }),
    shisha: await mayServe(ctx, { kind: 'shisha' }),
    settings: await settingsOf(ctx),
    displayFrom: await displayTime(ctx),
    displayCaseCm: RAMADAN_DISPLAY.caseHeightCm,
    checks: await idChecks(ctx),
  }
}

export async function saveServing(ctx: Ctx, body: ServingSettings) {
  await ctx.saveSetting(KEY, body, ctx.branch)
  await ctx.audit('compliance.serving_changed', { entity: 'branch', entityId: ctx.branch, details: body })
  await ctx.live('compliance')
  return { ok: true as const }
}

export async function addIdCheck(ctx: Ctx, body: BodyOf<typeof complianceApi.addIdCheck>) {
  await ctx.tx
    .insertInto('compliance.idCheck')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      kind: body.kind,
      outcome: body.outcome,
      document: body.document,
      reason: body.outcome === 'refused' ? body.reason : null,
      orderRef: body.orderRef || null,
      userId: ctx.actor.id,
      userName: ctx.actor.name,
      deviceId: ctx.actor.deviceId,
      at: ctx.now.toISOString(),
    })
    .execute()
  await ctx.live('compliance')
  return { ok: true as const }
}

/** Whether this branch may sell pork, by the rule and the permit on file. */
export async function porkStatusOf(ctx: Ctx, branch: Branch): Promise<PorkStatus> {
  const record = await ctx.tx
    .selectFrom('compliance.item as i')
    .innerJoin('compliance.itemRecord as r', 'r.itemId', 'i.id')
    .select('r.expiresOn')
    .where('i.branchId', '=', branch.id)
    .where('i.ruleKey', '=', 'pork_permit_dxb')
    .orderBy('r.recordedAt', 'desc')
    .orderBy('r.id', 'desc')
    .executeTakeFirst()
  return porkStatus(branch, !!record && (!record.expiresOn || record.expiresOn >= localDate(ctx.now)))
}

export const porkStatusHere = async (ctx: Ctx) => porkStatusOf(ctx, await currentBranch(ctx))

/** Eaten elsewhere: collected, delivered or ordered on the online shop. Allowed by day with the permit. */
const OFF_BY_DAY: readonly Channel[] = ['takeaway', 'own_delivery', 'aggregator', 'phone', 'web']

/** The venue's confirmed Ramadan, when this moment falls inside it. */
export async function ramadanAt(ctx: Ctx, at: Date) {
  const { ramadan } = await settingsOf(ctx)
  const day = localDate(at)
  return ramadan && day >= ramadan.from && day <= ramadan.to ? ramadan : null
}

/**
 * Sharjah in Ramadan: no dine-in by day, and takeaway or delivery only with the daytime permit. Null: nothing
 * stops it.
 */
export async function ramadanStop(
  ctx: Ctx,
  input: { channel: Channel; at: Date },
): Promise<'ramadan_dine_in' | 'ramadan_permit' | null> {
  const branch = await currentBranch(ctx)
  if (!ramadanAsks(branch.emirate).includes('no_daytime_dine_in')) return null
  const ramadan = await ramadanAt(ctx, input.at)
  const { dineInClosedFrom: from, dineInClosedTo: to } = ramadan ?? {}
  if (!from || !to || !isOn({ from, to }, input.at)) return null
  if (!OFF_BY_DAY.includes(input.channel)) return 'ramadan_dine_in'
  const permit = await ctx.tx
    .selectFrom('compliance.item as i')
    .innerJoin('compliance.itemRecord as r', 'r.itemId', 'i.id')
    .select('r.expiresOn')
    .where('i.branchId', '=', branch.id)
    .where('i.ruleKey', '=', 'ramadan_daytime_shj')
    .orderBy('r.recordedAt', 'desc')
    .orderBy('r.id', 'desc')
    .executeTakeFirst()
  const valid = permit && (!permit.expiresOn || permit.expiresOn >= localDate(input.at))
  return valid ? null : 'ramadan_permit'
}
