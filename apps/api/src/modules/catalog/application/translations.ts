import type {
  BodyOf,
  catalogApi,
  GuestMenu,
  MenuLanguage,
  MenuTextKind,
  TranslationRow,
  TranslationSettings,
} from '@mubinflow/contracts'
import { TranslationSettings as Settings } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { translator } from '../infrastructure/translator.ts'

const KEY = 'catalog.languages'
const readLanguages = (ctx: Ctx) => ctx.setting(KEY, Settings, { languages: [] })

export async function translationSettings(ctx: Ctx) {
  return { ...(await readLanguages(ctx)), canDraft: translator(ctx.services) !== null }
}

export async function saveTranslationSettings(ctx: Ctx, input: TranslationSettings) {
  // The menu belongs to the company, and so do its languages.
  await ctx.saveSetting(KEY, input, null)
  await ctx.audit('catalog.languages_saved', { details: { languages: input.languages } })
  await ctx.live('catalog', { branchId: null })
  return { ok: true as const }
}

interface Source {
  kind: MenuTextKind
  id: string
  name: string
  nameAr: string | null
  description: string | null
}

/** Every English text a guest can meet on the menu. */
async function sources(ctx: Ctx): Promise<Source[]> {
  const sections = await ctx.tx
    .selectFrom('catalog.section as s')
    .innerJoin('catalog.menu as m', 'm.id', 's.menuId')
    .select(['s.id', 's.name', 's.nameAr'])
    .where('m.status', '!=', 'archived')
    .orderBy('s.name')
    .execute()
  const items = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'name', 'nameAr', 'description'])
    .where('status', '=', 'active')
    .orderBy('name')
    .execute()
  const groups = await ctx.tx
    .selectFrom('catalog.optionGroup')
    .select(['id', 'name', 'nameAr'])
    .where('status', '=', 'active')
    .orderBy('name')
    .execute()
  const options = await ctx.tx
    .selectFrom('catalog.option')
    .select(['id', 'name', 'nameAr'])
    .where('status', '=', 'active')
    .orderBy('name')
    .execute()
  const plain = (kind: MenuTextKind) => (r: { id: string; name: string; nameAr: string | null }) => ({
    kind,
    ...r,
    description: null,
  })
  return [
    ...sections.map(plain('section')),
    ...items.map((i) => ({ kind: 'item' as const, ...i })),
    ...groups.map(plain('group')),
    ...options.map(plain('option')),
  ]
}

const stored = (ctx: Ctx, lang: string) =>
  ctx.tx.selectFrom('catalog.translation').selectAll().where('lang', '=', lang).execute()

/** Whether it was made from the English there is now. */
const current = (
  row: { sourceName: string; sourceDescription: string | null },
  source: { name: string; description: string | null },
) => row.sourceName === source.name && (row.sourceDescription ?? '') === (source.description ?? '')

export async function translations(ctx: Ctx, lang: MenuLanguage): Promise<TranslationRow[]> {
  const rows = new Map((await stored(ctx, lang)).map((r) => [`${r.kind}:${r.targetId}`, r]))
  return (await sources(ctx)).map((source) => {
    const row = rows.get(`${source.kind}:${source.id}`)
    return {
      ...source,
      text: row ? { name: row.name, description: row.description } : null,
      status: !row ? 'missing' : !current(row, source) ? 'stale' : row.approvedAt ? 'approved' : 'draft',
      origin: (row?.origin ?? null) as TranslationRow['origin'],
    }
  })
}

type Input = { kind: MenuTextKind; id: string; name: string; description: string | null }

/** Keeps texts as drafts. One that is the same as the approved one stays approved. */
async function keep(ctx: Ctx, lang: MenuLanguage, origin: 'typed' | 'imported' | 'machine', input: Input[]) {
  await ctx.lock(`catalog.translations:${lang}`)
  const known = new Map((await sources(ctx)).map((s) => [`${s.kind}:${s.id}`, s]))
  const before = new Map((await stored(ctx, lang)).map((r) => [`${r.kind}:${r.targetId}`, r]))
  let kept = 0
  for (const row of input) {
    const key = `${row.kind}:${row.id}`
    const source = known.get(key)
    if (!source) continue
    const old = before.get(key)
    if (
      old &&
      old.name === row.name &&
      (old.description ?? '') === (row.description ?? '') &&
      current(old, source)
    ) {
      continue
    }
    const values = {
      name: row.name,
      description: row.description || null,
      sourceName: source.name,
      sourceDescription: source.description,
      origin,
      approvedAt: null,
      approvedBy: null,
    }
    await ctx.tx
      .insertInto('catalog.translation')
      .values({
        id: sql<string>`platform.stable_id('catalog.translation', ${ctx.companyId}::text, ${lang}::text, ${key}::text)`,
        companyId: ctx.companyId,
        lang,
        kind: row.kind,
        targetId: row.id,
        ...values,
      })
      .onConflict((c) => c.columns(['companyId', 'lang', 'kind', 'targetId']).doUpdateSet(values))
      .execute()
    kept += 1
  }
  await ctx.live('catalog', { branchId: null })
  return kept
}

export async function saveTranslations(ctx: Ctx, input: BodyOf<typeof catalogApi.saveTranslations>) {
  const kept = await keep(ctx, input.lang, input.origin, input.rows)
  await ctx.audit('catalog.translations_saved', {
    details: { lang: input.lang, origin: input.origin, count: kept },
  })
  return { ok: true as const }
}

export async function draftTranslations(ctx: Ctx, lang: MenuLanguage) {
  const service = translator(ctx.services)
  if (!service) throw invalid('no_translator', 'No translating service is connected')
  // Only what has nothing usable: a person's own words are never written over.
  const wanted = (await translations(ctx, lang)).filter((r) => r.status === 'missing' || r.status === 'stale')
  const batch = wanted.slice(0, 500)
  const texts = batch.flatMap((r) => [r.name, ...(r.description ? [r.description] : [])])
  const made = await service.translate(texts, lang)
  let at = 0
  const rows = batch.map((r) => ({
    kind: r.kind,
    id: r.id,
    name: (made[at++] ?? r.name).slice(0, 200),
    description: r.description ? (made[at++] ?? r.description).slice(0, 1_000) : null,
  }))
  const drafted = await keep(ctx, lang, 'machine', rows)
  await ctx.audit('catalog.translations_drafted', { details: { lang, count: drafted } })
  return { drafted }
}

/** A person approves what they read: the name they saw must still be the one kept. */
export async function approveTranslations(ctx: Ctx, input: BodyOf<typeof catalogApi.approveTranslations>) {
  await ctx.lock(`catalog.translations:${input.lang}`)
  const seen = new Map(input.rows.map((r) => [`${r.kind}:${r.id}`, r.name]))
  const rows = await translations(ctx, input.lang)
  let approved = 0
  for (const row of rows) {
    if (row.status !== 'draft' || seen.get(`${row.kind}:${row.id}`) !== row.text?.name) continue
    await ctx.tx
      .updateTable('catalog.translation')
      .set({ approvedAt: ctx.now.toISOString(), approvedBy: ctx.actor.name })
      .where('lang', '=', input.lang)
      .where('kind', '=', row.kind)
      .where('targetId', '=', row.id)
      .execute()
    approved += 1
  }
  await ctx.audit('catalog.translations_approved', { details: { lang: input.lang, count: approved } })
  await ctx.live('catalog', { branchId: null })
  return { approved }
}

/** What guests may see of these things: approved, and made from the English there is now. */
export async function approvedTranslations(
  ctx: Ctx,
  ids: readonly string[],
): Promise<NonNullable<GuestMenu['translations']>> {
  const { languages } = await readLanguages(ctx)
  const out: NonNullable<GuestMenu['translations']> = {}
  if (languages.length === 0 || ids.length === 0) return out
  const english = new Map((await sources(ctx)).map((s) => [`${s.kind}:${s.id}`, s]))
  const rows = await ctx.tx
    .selectFrom('catalog.translation')
    .selectAll()
    .where('lang', 'in', languages)
    .where('targetId', 'in', [...ids])
    .where('approvedAt', 'is not', null)
    .execute()
  // A language is offered once chosen, also while it is still empty and shows English.
  for (const lang of languages) out[lang] = {}
  for (const row of rows) {
    const source = english.get(`${row.kind}:${row.targetId}`)
    const texts = out[row.lang]
    if (source && texts && current(row, source)) {
      texts[row.targetId] = { name: row.name, description: row.description }
    }
  }
  return out
}
