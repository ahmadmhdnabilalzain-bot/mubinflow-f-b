import { BookInput } from '@mubinflow/contracts'
import { businessDay, fillMessage } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { AppError } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { availability, book } from '../../reservations/index.ts'
import {
  asksForPerson,
  asksToBook,
  type ChatData,
  type ChatInput,
  type ChatStep,
  languageOf,
  mentionsAllergy,
  readDay,
  readParty,
  readTime,
  readYes,
} from '../domain/chat.ts'
import { CHAT } from '../domain/chat-texts.ts'
import { whenFor } from '../domain/texts.ts'
import { type Extra, queueMessage, venueName } from './outbox.ts'

const MINUTE = 60_000
/** A guest who stops answering starts afresh next time. */
const PATIENCE_MS = 30 * MINUTE
/** While a colleague is writing with the guest, the automatic booking keeps out. */
const STAFF_QUIET_MS = 2 * 60 * MINUTE
/** Upcoming bookings one number can hold through chat, as on the booking page. */
const MAX_PER_PHONE = 3

export interface Thread {
  id: string
  phone: string
  name: string | null
}

export async function say(ctx: Ctx, thread: Thread, body: string, extra: Extra = {}) {
  await queueMessage(ctx, {
    threadId: thread.id,
    channel: 'whatsapp',
    kind: 'auto',
    body,
    extra,
    expiresAt: new Date(ctx.now.getTime() + 60 * MINUTE),
  })
}

export const end = (ctx: Ctx, thread: Thread) =>
  ctx.tx.deleteFrom('inbox.chat').where('id', '=', thread.id).execute()

export async function keep(ctx: Ctx, thread: Thread, step: ChatStep, data: object) {
  const values = {
    step,
    data: json(data),
    expiresAt: new Date(ctx.now.getTime() + PATIENCE_MS).toISOString(),
  }
  await ctx.tx
    .insertInto('inbox.chat')
    .values({ id: thread.id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
}

/** The automatic exchange did not understand, or was asked to stop: a person takes over. */
export async function handOver(ctx: Ctx, thread: Thread, language: 'en' | 'ar') {
  await end(ctx, thread)
  await askForPerson(ctx, thread)
  await say(ctx, thread, CHAT[language].person)
}

/** Marks the conversation and tells the people who answer it. */
async function askForPerson(ctx: Ctx, thread: Thread) {
  await ctx.tx
    .updateTable('inbox.thread')
    .set({ needsPersonAt: ctx.now.toISOString() })
    .where('id', '=', thread.id)
    .execute()
  await ctx.notify({
    kind: 'inbox.needs_person',
    severity: 'warning',
    permission: 'inbox.reply',
    params: { who: thread.name ?? `\u2066${thread.phone}\u2069` },
    link: `/inbox?thread=${thread.id}`,
    dedupeKey: `inbox.needs_person:${thread.id}:${Math.floor(ctx.now.getTime() / (10 * MINUTE))}`,
  })
}

const today = async (ctx: Ctx) => businessDay(ctx.now, (await getBranch(ctx)).closingHour)

const dayName = (date: string, language: 'en' | 'ar') => whenFor(`${date}T08:00:00Z`, language).date

async function askDay(ctx: Ctx, thread: Thread, data: ChatData) {
  const t = CHAT[data.language]
  const now = await today(ctx)
  const tomorrow = new Date(Date.parse(`${now}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  await keep(ctx, thread, 'day', data)
  await say(ctx, thread, fillMessage(t.day, { venue: await venueName(ctx, data.language) }), {
    choices: [
      { id: `day:${now}`, title: t.today },
      { id: `day:${tomorrow}`, title: t.tomorrow },
    ],
  })
}

const freeTimes = async (ctx: Ctx, date: string, party: number) =>
  (await availability(ctx, { date, partySize: party })).filter((s) => s.free).map((s) => s.time)

/** At most ten rows fit in a WhatsApp list: spread over the day. */
function spread(times: string[], most = 10): string[] {
  if (times.length <= most) return times
  return Array.from(
    { length: most },
    (_, i) => times[Math.round((i * (times.length - 1)) / (most - 1))] as string,
  )
}

async function askTime(ctx: Ctx, thread: Thread, data: ChatData & { date: string; party: number }) {
  const t = CHAT[data.language]
  const times = await freeTimes(ctx, data.date, data.party)
  const values = { date: dayName(data.date, data.language), people: String(data.party) }
  if (times.length === 0) {
    await keep(ctx, thread, 'day', { language: data.language, notes: data.notes })
    await say(ctx, thread, fillMessage(t.full, values))
    return
  }
  await keep(ctx, thread, 'time', data)
  await say(ctx, thread, fillMessage(t.time, values), {
    choices: spread(times).map((time) => ({ id: `time:${time}`, title: time })),
    listLabel: t.choose,
  })
}

/** While a colleague is writing with the guest, nothing automatic speaks. */
export async function staffIsWriting(ctx: Ctx, thread: Thread): Promise<boolean> {
  const staff = await ctx.tx
    .selectFrom('inbox.message')
    .select('id')
    .where('threadId', '=', thread.id)
    .where('direction', '=', 'out')
    .where('sentBy', 'is not', null)
    .where('at', '>', new Date(ctx.now.getTime() - STAFF_QUIET_MS).toISOString())
    .limit(1)
    .executeTakeFirst()
  return staff !== undefined
}

/** The exchange that is open with this guest, if it has not gone stale. */
export async function openChat(ctx: Ctx, thread: Thread) {
  const row = await ctx.tx
    .selectFrom('inbox.chat')
    .select(['step', 'data', 'expiresAt'])
    .where('id', '=', thread.id)
    .forUpdate()
    .executeTakeFirst()
  return row && Date.parse(row.expiresAt) > ctx.now.getTime() ? row : null
}

/** Takes the next step of the exchange for a message that just came in. */
export async function continueChat(ctx: Ctx, thread: Thread, input: ChatInput): Promise<void> {
  const open = await openChat(ctx, thread)
  if (!open && !asksToBook(input.text)) return
  if (await staffIsWriting(ctx, thread)) {
    await end(ctx, thread)
    return
  }
  const remark = mentionsAllergy(input.text) ? input.text.trim().slice(0, 500) : undefined
  if (!open) {
    await askDay(ctx, thread, { language: languageOf(input.text), notes: remark })
    return
  }
  const data = { ...(open.data as ChatData), ...(remark ? { notes: remark } : {}) }
  const t = CHAT[data.language]
  if (asksForPerson(input.text)) return handOver(ctx, thread, data.language)
  const step = open.step as ChatStep

  if (step !== 'confirm' && readYes(input) === false) {
    await end(ctx, thread)
    return say(ctx, thread, t.stopped)
  }
  if (step === 'day') {
    const date = readDay(input, await today(ctx))
    if (!date || date < (await today(ctx))) return handOver(ctx, thread, data.language)
    const next = { ...data, date }
    if (data.party) return askTime(ctx, thread, { ...next, party: data.party })
    await keep(ctx, thread, 'party', next)
    return say(ctx, thread, t.party, {
      choices: Array.from({ length: 10 }, (_, i) => ({ id: `party:${i + 1}`, title: String(i + 1) })),
      listLabel: t.choose,
    })
  }
  if (step === 'party') {
    const party = readParty(input)
    if (!party || !data.date) return handOver(ctx, thread, data.language)
    return askTime(ctx, thread, { ...data, date: data.date, party })
  }
  if (!data.date || !data.party) return handOver(ctx, thread, data.language)
  const values = { date: dayName(data.date, data.language), people: String(data.party) }
  if (step === 'time') {
    const time = readTime(input, await freeTimes(ctx, data.date, data.party))
    if (!time) return handOver(ctx, thread, data.language)
    await keep(ctx, thread, 'confirm', { ...data, time })
    return say(ctx, thread, fillMessage(t.confirm, { ...values, time }), {
      choices: [
        { id: 'yes', title: t.yes },
        { id: 'no', title: t.no },
      ],
    })
  }
  const yes = readYes(input)
  if (yes === null) return handOver(ctx, thread, data.language)
  if (!yes) {
    await end(ctx, thread)
    return say(ctx, thread, t.stopped)
  }
  const { count } = await ctx.tx
    .selectFrom('inbox.booking')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('branchId', '=', ctx.branch)
    .where('phone', '=', thread.phone)
    .where('status', '=', 'booked')
    .where('at', '>', ctx.now.toISOString())
    .executeTakeFirstOrThrow()
  if (Number(count) >= MAX_PER_PHONE) return handOver(ctx, thread, data.language)
  const booking = BookInput.safeParse({
    date: data.date,
    time: data.time,
    partySize: data.party,
    name: thread.name?.trim() || thread.phone,
    phone: thread.phone,
    language: data.language,
    source: 'whatsapp',
    notes: data.notes,
  })
  if (!booking.success) return handOver(ctx, thread, data.language)
  try {
    // Refusals are thrown before anything is written, so the exchange can go on in the same transaction.
    await book(ctx, booking.data)
  } catch (error) {
    if (!(error instanceof AppError)) throw error
    await say(ctx, thread, t.gone)
    return askTime(ctx, thread, { ...data, date: data.date, party: data.party })
  }
  // The confirmation goes out when reservations announces the booking.
  await end(ctx, thread)
  // The allergy is on the booking; whether the kitchen can serve them safely is for a person to say.
  if (data.notes) await askForPerson(ctx, thread)
}
