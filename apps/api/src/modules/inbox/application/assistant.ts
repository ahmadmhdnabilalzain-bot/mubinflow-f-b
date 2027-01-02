/**
 * The assistant that answers the telephone. It takes a booking by a fixed exchange: day, people, time, yes. It says that
 * it is a machine, passes to a person when asked, when it does not understand twice and when anything is said about an
 * allergy, and it answers no question about the food.
 */
import { type AssistantSettings, BookInput } from '@mubinflow/contracts'
import { businessDay, fillMessage, normalisePhone } from '@mubinflow/core'
import { sql } from 'kysely'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { infoOf } from '../../../platform/connectors/connector.ts'
import type { Ctx } from '../../../platform/context.ts'
import { json, withSystem } from '../../../platform/db.ts'
import { AppError, invalid, notFound } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { getBranch } from '../../identity/index.ts'
import { availability, book } from '../../reservations/index.ts'
import { mentionsAllergy } from '../domain/chat.ts'
import { whenFor } from '../domain/texts.ts'
import {
  spokenDay,
  spokenLanguage,
  spokenParty,
  spokenTime,
  spokenYes,
  wantsPerson,
  wantsTable,
} from '../domain/voice.ts'
import { VOICE } from '../domain/voice-texts.ts'
import { voiceCompanies, voiceCompany } from '../infrastructure/voice/registry.ts'
import type { CallTurn, VoiceReply } from '../infrastructure/voice/service.ts'
import { venueName } from './outbox.ts'
import { inboxSettings } from './settings.ts'
import { ensureThread } from './threads.ts'

const addressOf = (services: Services, id: string) => `${services.guestUrl()}/api/inbox/voice/${id}`

const held = (ctx: Ctx, branchId: string) =>
  ctx.tx.selectFrom('inbox.assistant').selectAll().where('outletBranchId', '=', branchId).executeTakeFirst()

export async function assistantSettings(ctx: Ctx): Promise<AssistantSettings> {
  const row = await held(ctx, ctx.branch)
  return {
    provider: row?.provider ?? null,
    handoverPhone: row?.handoverPhone ?? '',
    saved: row?.secretKeys ?? [],
    companies: voiceCompanies.map(infoOf),
    address: row ? addressOf(ctx.services, row.id) : null,
    lastCalledAt: row?.lastCalledAt ?? null,
  }
}

export async function saveAssistant(
  ctx: Ctx,
  input: { provider: string | null; handoverPhone: string; fields: Record<string, string> },
): Promise<void> {
  await ctx.lock(`inbox.assistant:${ctx.branch}`)
  if (input.provider === null) {
    await ctx.tx.deleteFrom('inbox.assistant').where('outletBranchId', '=', ctx.branch).execute()
    return ctx.audit('inbox.assistant_removed', {})
  }
  const company = voiceCompany(input.provider)
  if (!company) throw invalid('unknown_company', 'This company is not on the list')
  const handoverPhone = normalisePhone(input.handoverPhone)
  if (!handoverPhone) throw invalid('handover_needed', 'Enter the number a caller is passed to')
  const before = await held(ctx, ctx.branch)
  const same = before?.provider === company.id ? before : undefined
  const [plain = '{}'] = await ctx.unseal(same?.sealedFields ? [same.sealedFields] : [])
  const saved = JSON.parse(plain) as Record<string, string>
  const secrets: Record<string, string> = {}
  for (const f of company.fields) {
    const value = input.fields[f.key]?.trim() || saved[f.key]
    if (!value) throw invalid('connection_incomplete', 'Fill in everything this company asks for')
    secrets[f.key] = value
  }
  const values = {
    provider: company.id,
    handoverPhone,
    sealedFields: await ctx.seal(JSON.stringify(secrets)),
    secretKeys: Object.keys(secrets),
  }
  await ctx.tx
    .insertInto('inbox.assistant')
    .values({ id: ctx.newId(), companyId: ctx.companyId, outletBranchId: ctx.branch, ...values })
    .onConflict((c) => c.columns(['companyId', 'outletBranchId']).doUpdateSet(values))
    .execute()
  await ctx.audit('inbox.assistant_saved', { details: { provider: company.id } })
}

// ---------------------------------------------------------------- one call

type Step = 'language' | 'what' | 'day' | 'party' | 'time' | 'confirm'
interface CallData {
  language: 'en' | 'ar'
  /** Answers in a row that were not understood. */
  misses: number
  date?: string
  party?: number
  time?: string
}

const MINUTE = 60_000
const MAX_PER_PHONE = 3

async function keep(ctx: Ctx, id: string, step: Step, data: CallData) {
  const values = {
    step,
    data: json(data),
    expiresAt: new Date(ctx.now.getTime() + 15 * MINUTE).toISOString(),
  }
  await ctx.tx
    .insertInto('inbox.assistantCall')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
}

const end = (ctx: Ctx, id: string) => ctx.tx.deleteFrom('inbox.assistantCall').where('id', '=', id).execute()

/** To a person, with the conversation flagged so that it is called back if nobody picks up. */
async function toPerson(
  ctx: Ctx,
  id: string,
  turn: CallTurn,
  to: string,
  lines: VoiceReply['lines'],
): Promise<VoiceReply> {
  await end(ctx, id)
  const phone = turn.from ? normalisePhone(turn.from) : null
  if (phone) {
    const threadId = await ensureThread(ctx, phone)
    await ctx.tx
      .updateTable('inbox.thread')
      .set({ needsPersonAt: ctx.now.toISOString() })
      .where('id', '=', threadId)
      .execute()
    await ctx.notify({
      kind: 'inbox.needs_person',
      severity: 'warning',
      permission: 'inbox.reply',
      params: { who: `\u2066${phone}\u2069` },
      link: `/inbox?thread=${threadId}`,
      dedupeKey: `inbox.needs_person:${id}`,
    })
    await ctx.live('inbox', { id: threadId })
  }
  return { lines, next: { do: 'transfer', to } }
}

const today = async (ctx: Ctx) => businessDay(ctx.now, (await getBranch(ctx)).closingHour)
const freeTimes = async (ctx: Ctx, date: string, party: number) =>
  (await availability(ctx, { date, partySize: party })).filter((s) => s.free).map((s) => s.time)

/** A few times spread over what is free: a list read aloud has to be short. */
const few = (times: string[]) =>
  times.length <= 4
    ? times
    : [0, 1, 2, 3].map((i) => times[Math.round((i * (times.length - 1)) / 3)] as string)

export async function answerTurn(ctx: Ctx, turn: CallTurn, handover: string): Promise<VoiceReply> {
  const id = (
    await sql<{
      id: string
    }>`select platform.stable_id(${ctx.companyId}::text, 'inbox.assistant', ${turn.call}::text) as id`.execute(
      ctx.tx,
    )
  ).rows[0]?.id as string
  await ctx.lock(`inbox.assistant_call:${id}`)
  const open = await ctx.tx
    .selectFrom('inbox.assistantCall')
    .select(['step', 'data', 'expiresAt'])
    .where('id', '=', id)
    .executeTakeFirst()
  const fresh = !open || Date.parse(open.expiresAt) <= ctx.now.getTime()

  if (fresh) {
    await keep(ctx, id, 'language', { language: 'ar', misses: 0 })
    const venue = async (language: 'en' | 'ar') => venueName(ctx, language)
    const recorded = (await inboxSettings(ctx)).keepRecordings
    return {
      lines: [
        { language: 'ar', text: fillMessage(VOICE.greetingAr, { venue: await venue('ar') }) },
        { language: 'en', text: fillMessage(VOICE.greetingEn, { venue: await venue('en') }) },
        ...(recorded
          ? [
              { language: 'ar' as const, text: VOICE.recordingAr },
              { language: 'en' as const, text: VOICE.recordingEn },
            ]
          : []),
      ],
      next: { do: 'listen', language: 'ar' },
    }
  }

  const step = open.step as Step
  let data = open.data as CallData
  const say = (key: keyof (typeof VOICE)['en'], values: Record<string, string> = {}) => ({
    language: data.language,
    text: fillMessage(VOICE[data.language][key], values),
  })
  const person = (...before: VoiceReply['lines']) =>
    toPerson(ctx, id, turn, handover, [...before, say('person')])
  const ask = async (
    next: Step,
    changes: Partial<CallData>,
    ...lines: VoiceReply['lines']
  ): Promise<VoiceReply> => {
    data = { ...data, ...changes }
    await keep(ctx, id, next, data)
    return { lines, next: { do: 'listen', language: data.language } }
  }

  // Before anything is understood: whoever wants a person gets one, and nothing about an allergy is acted on.
  if (wantsPerson(turn.said, turn.digit)) return person()
  if (mentionsAllergy(turn.said)) return toPerson(ctx, id, turn, handover, [say('allergy')])
  /** Said again once; the second time a person takes over. */
  const miss = async () => {
    if (data.misses >= 1) return person()
    const again =
      step === 'what' ? say('what') : step === 'day' ? say('day') : step === 'party' ? say('party') : null
    if (step === 'language') {
      data = { ...data, misses: data.misses + 1 }
      await keep(ctx, id, step, data)
      return {
        lines: [
          { language: 'ar' as const, text: VOICE.ar.again },
          { language: 'en' as const, text: 'For English press 2.' },
        ],
        next: { do: 'listen' as const, language: 'ar' as const },
      }
    }
    return ask(step, { misses: data.misses + 1 }, say('again'), ...(again ? [again] : []))
  }

  if (step === 'language') {
    const language = spokenLanguage(turn.said, turn.digit)
    if (!language) return miss()
    data = { ...data, language }
    return ask('what', { misses: 0 }, say('what'))
  }
  if (step === 'what') {
    // Anything but a booking is a question, and questions are for people.
    return wantsTable(turn.said) ? ask('day', { misses: 0 }, say('day')) : miss()
  }
  if (step === 'day') {
    const date = spokenDay(turn.said, await today(ctx))
    return date ? ask('party', { date, misses: 0 }, say('party')) : miss()
  }
  if (step === 'party') {
    const party = spokenParty(turn.said, turn.digit)
    if (!party || !data.date) return miss()
    const times = await freeTimes(ctx, data.date, party)
    if (times.length === 0) return ask('day', { misses: data.misses + 1 }, say('full'), say('day'))
    return ask('time', { party, misses: 0 }, say('time', { times: few(times).join(', ') }))
  }
  if (!data.date || !data.party) return person()
  const values = {
    date: whenFor(`${data.date}T08:00:00Z`, data.language).date,
    people: String(data.party),
  }
  if (step === 'time') {
    const time = spokenTime(turn.said, await freeTimes(ctx, data.date, data.party))
    return time ? ask('confirm', { time, misses: 0 }, say('confirm', { ...values, time })) : miss()
  }
  const yes = spokenYes(turn.said, turn.digit)
  if (yes === null) return miss()
  if (!yes) {
    await end(ctx, id)
    return { lines: [say('stopped')], next: { do: 'hang_up' } }
  }
  const phone = turn.from ? normalisePhone(turn.from) : null
  // Without a number nobody could be told, and one number does not fill the diary.
  if (!phone) return person()
  const { count } = await ctx.tx
    .selectFrom('inbox.booking')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('branchId', '=', ctx.branch)
    .where('phone', '=', phone)
    .where('status', '=', 'booked')
    .where('at', '>', ctx.now.toISOString())
    .executeTakeFirstOrThrow()
  if (Number(count) >= MAX_PER_PHONE) return person()
  const booking = BookInput.safeParse({
    date: data.date,
    time: data.time,
    partySize: data.party,
    name: phone,
    phone,
    language: data.language,
    source: 'phone',
  })
  if (!booking.success) return person()
  try {
    await book(ctx, booking.data)
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    const times = await freeTimes(ctx, data.date, data.party)
    if (times.length === 0) return ask('day', {}, say('gone'), say('day'))
    return ask('time', {}, say('gone'), say('time', { times: few(times).join(', ') }))
  }
  await end(ctx, id)
  return { lines: [say('booked')], next: { do: 'hang_up' } }
}

/** A request from the telephone service: checked against the venue's key, then answered with what to say. */
export async function voiceWebhook(
  services: Services,
  assistantId: string,
  request: { headers: Record<string, unknown>; body: Buffer },
): Promise<{ contentType: string; body: string }> {
  const row = await withSystem(services.db, (tx) =>
    tx.selectFrom('inbox.assistant').selectAll().where('id', '=', assistantId).executeTakeFirst(),
  )
  const company = row && voiceCompany(row.provider)
  if (!row || !company) throw notFound('Telephone assistant')
  const who = { companyId: row.companyId, branchId: row.outletBranchId, actor: SYSTEM_ACTOR }
  const address = addressOf(services, row.id)
  return runAs(services, who, async (ctx) => {
    const [plain = '{}'] = await ctx.unseal(row.sealedFields ? [row.sealedFields] : [])
    const service = company.connect(JSON.parse(plain) as Record<string, string>)
    const turn = service.read(address, request.headers, request.body)
    if (!turn) throw new AppError(401, 'bad_signature', 'This request is not signed by the telephone service')
    await ctx.tx
      .updateTable('inbox.assistant')
      .set({ lastCalledAt: ctx.now.toISOString() })
      .where('id', '=', row.id)
      .execute()
    return service.answer(await answerTurn(ctx, turn, row.handoverPhone), address)
  })
}
