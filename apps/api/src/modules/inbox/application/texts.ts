import { type EditableText, type MessageText, type QuickReply, TextKind } from '@mubinflow/contracts'
import { normalisePhone, placesIn } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { DEFAULT_TEMPLATES, DEFAULT_TEXTS, PLACES } from '../domain/texts.ts'
import { stableId } from '../infrastructure/stable.ts'

export async function textOf(ctx: Ctx, kind: TextKind): Promise<MessageText> {
  const own = await ctx.tx
    .selectFrom('inbox.messageText')
    .select(['bodyEn', 'bodyAr', 'whatsappTemplate', 'enabled'])
    .where('kind', '=', kind)
    .executeTakeFirst()
  return {
    kind,
    ...(own ?? { ...DEFAULT_TEXTS[kind], whatsappTemplate: DEFAULT_TEMPLATES[kind], enabled: true }),
  }
}

export const listTexts = async (ctx: Ctx): Promise<EditableText[]> => {
  const items: EditableText[] = []
  for (const kind of TextKind.options) {
    items.push({ ...(await textOf(ctx, kind)), places: [...PLACES[kind]] })
  }
  return items
}

export async function saveText(ctx: Ctx, kind: TextKind, input: Omit<MessageText, 'kind'>): Promise<void> {
  const unknown = [...placesIn(input.bodyEn), ...placesIn(input.bodyAr)].filter(
    (p) => !PLACES[kind].includes(p),
  )
  if (unknown.length) {
    const places = unknown.map((p) => `{${p}}`).join(' ')
    throw invalid('unknown_place', `This text cannot use ${places}`, { places })
  }
  const carriesCode = kind === 'sign_in_code' || kind === 'gift_card'
  if (carriesCode && !(input.bodyEn.includes('{code}') && input.bodyAr.includes('{code}'))) {
    throw invalid('code_missing', 'Both texts need {code}')
  }
  await ctx.tx
    .insertInto('inbox.messageText')
    .values({
      id: await stableId(ctx, 'inbox.text', kind),
      companyId: ctx.companyId,
      kind,
      ...input,
    })
    .onConflict((c) => c.columns(['companyId', 'kind']).doUpdateSet(input))
    .execute()
  await ctx.audit('inbox.text_changed', { details: { kind } })
}

export async function resetText(ctx: Ctx, kind: TextKind): Promise<void> {
  await ctx.tx.deleteFrom('inbox.messageText').where('kind', '=', kind).execute()
  await ctx.audit('inbox.text_changed', { details: { kind } })
}

export const listReplies = async (ctx: Ctx): Promise<QuickReply[]> =>
  ctx.tx
    .selectFrom('inbox.quickReply')
    .select(['id', 'title', 'titleAr', 'bodyEn', 'bodyAr'])
    .orderBy('title')
    .execute()

export async function saveReply(ctx: Ctx, id: string, input: Omit<QuickReply, 'id'>): Promise<void> {
  await ctx.tx
    .insertInto('inbox.quickReply')
    .values({ id, companyId: ctx.companyId, ...input })
    .onConflict((c) => c.column('id').doUpdateSet(input))
    .execute()
  await ctx.live('inbox', { branchId: null })
}

export async function deleteReply(ctx: Ctx, id: string): Promise<void> {
  await ctx.tx.deleteFrom('inbox.quickReply').where('id', '=', id).execute()
  await ctx.live('inbox', { branchId: null })
}

// ---------------------------------------------------------------- numbers that get no marketing

export async function listDoNotCall(ctx: Ctx) {
  const { count } = await ctx.tx
    .selectFrom('inbox.doNotCall')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .executeTakeFirstOrThrow()
  const items = await ctx.tx
    .selectFrom('inbox.doNotCall')
    .select(['number', 'source', 'addedAt'])
    .orderBy('addedAt', 'desc')
    .orderBy('number')
    .limit(500)
    .execute()
  return { total: Number(count), items }
}

export const isOnDoNotCall = async (ctx: Ctx, number: string) =>
  (await ctx.tx
    .selectFrom('inbox.doNotCall')
    .select('id')
    .where('number', '=', number)
    .executeTakeFirst()) !== undefined

export async function addDoNotCall(ctx: Ctx, numbers: string[], source: 'asked' | 'list' | 'staff') {
  let added = 0
  const readable = [...new Set(numbers.flatMap((n) => normalisePhone(n) ?? []))]
  for (const number of readable) {
    const row = await ctx.tx
      .insertInto('inbox.doNotCall')
      .values({
        id: await stableId(ctx, 'inbox.dnc', number),
        companyId: ctx.companyId,
        number,
        source,
        addedAt: ctx.now.toISOString(),
      })
      .onConflict((c) => c.doNothing())
      .returning('id')
      .executeTakeFirst()
    if (row) added += 1
  }
  if (added && source !== 'asked') await ctx.audit('inbox.do_not_call_added', { details: { added, source } })
  return { added, unreadable: numbers.filter((n) => !normalisePhone(n)).length }
}

export async function removeDoNotCall(ctx: Ctx, number: string): Promise<void> {
  await ctx.tx.deleteFrom('inbox.doNotCall').where('number', '=', number).execute()
  await ctx.audit('inbox.do_not_call_removed', { details: { number } })
}
