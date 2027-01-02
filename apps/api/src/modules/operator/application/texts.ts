import type { BodyOf, CheckedLanguage, textsApi } from '@mubinflow/contracts'
import type { StaffCtx } from './staff-context.ts'

export async function checkedTexts(ctx: StaffCtx, lang: CheckedLanguage) {
  const rows = await ctx.tx
    .selectFrom('operator.checkedText')
    .select(['key', 'text', 'english', 'checkedBy', 'at'])
    .where('lang', '=', lang)
    .orderBy('key')
    .execute()
  return rows
}

export async function confirmTexts(
  ctx: StaffCtx,
  lang: CheckedLanguage,
  input: BodyOf<typeof textsApi.confirmTexts>,
) {
  ctx.requireSeller('business')
  const at = ctx.now.toISOString()
  for (const item of input.items) {
    const values = { text: item.text, english: item.english, checkedBy: input.checkedBy, at }
    await ctx.tx
      .insertInto('operator.checkedText')
      .values({ lang, key: item.key, ...values })
      .onConflict((c) => c.columns(['lang', 'key']).doUpdateSet(values))
      .execute()
  }
  await ctx.log('texts_confirmed', { details: { lang, count: input.items.length, by: input.checkedBy } })
  return { ok: true as const }
}

export async function unconfirmTexts(ctx: StaffCtx, lang: CheckedLanguage, keys: readonly string[]) {
  ctx.requireSeller('business')
  await ctx.tx
    .deleteFrom('operator.checkedText')
    .where('lang', '=', lang)
    .where('key', 'in', [...keys])
    .execute()
  await ctx.log('texts_unconfirmed', { details: { lang, count: keys.length } })
  return { ok: true as const }
}
