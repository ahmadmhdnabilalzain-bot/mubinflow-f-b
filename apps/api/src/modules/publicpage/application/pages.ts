import {
  PAGE_PARTS,
  PageContent,
  type PageExtra,
  type PageSettings,
  type PageSettingsView,
  type PageSource,
  type PageStep,
  type PublicPage,
} from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import { sql } from 'kysely'
import { can, SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { json, withSystem } from '../../../platform/db.ts'
import { conflict, forbidden, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { getBranch, listBrands } from '../../identity/index.ts'
import { ticketsOffered } from '../../nightlife/index.ts'
import { branchOfHost, leftoversOffered, shopWays } from '../../ordering/index.ts'
import { giftCardsOffered } from '../../payments/index.ts'
import { bookingHours, bookingPagePath, waitlistOpen } from '../../reservations/index.ts'
import { privateEventsOffered } from '../../segments/index.ts'
import { slugFrom } from '../domain/slug.ts'

const DAY = 24 * 60 * 60_000
const GUEST = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Public page' }

const pageOf = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('publicpage.page')
    .select(['slug', 'published', 'content'])
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()

/** What the venue offers today, whatever its page says. */
async function offers(ctx: Ctx) {
  const { pickup, delivery } = await shopWays(ctx)
  return { dineIn: (await bookingPagePath(ctx)) !== null, delivery, pickup }
}

/** Whose page a name is. A name that is not published looks like one nobody has. */
export async function publishedPage(services: Services, slug: string) {
  const found = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('publicpage.page')
      .select(['companyId', 'branchId'])
      .where('slug', '=', slug)
      .where('published', '=', true)
      .executeTakeFirst(),
  )
  if (!found) throw notFound('Page')
  return found
}

/** Runs work in the branch a published page belongs to. */
async function atPage<T>(ctx: PublicCtx, slug: string, work: (inside: Ctx) => Promise<T>): Promise<T> {
  const page = await publishedPage(ctx.services, slug)
  return runAs(ctx.services, { ...page, actor: GUEST }, work)
}

/** On a venue's own web address, the front door is its public page once one is published. */
export async function frontDoor(services: Services, host: string, path: string): Promise<string | null> {
  if (path !== '/') return null
  const branchId = await branchOfHost(services, host)
  if (!branchId) return null
  const page = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('publicpage.page')
      .select('slug')
      .where('branchId', '=', branchId)
      .where('published', '=', true)
      .executeTakeFirst(),
  )
  return page ? `/v/${page.slug}` : null
}

async function extrasOf(ctx: Ctx): Promise<PageExtra[]> {
  const offered: [PageExtra, (ctx: Ctx) => Promise<boolean>][] = [
    ['waitlist', waitlistOpen],
    ['tickets', ticketsOffered],
    ['gift_card', giftCardsOffered],
    ['private_event', privateEventsOffered],
    ['leftovers', leftoversOffered],
  ]
  const extras: PageExtra[] = []
  // One after the other: they share the request's one database connection.
  for (const [extra, isOffered] of offered) if (await isOffered(ctx)) extras.push(extra)
  return extras
}

/** What the page of the context's branch shows. */
export async function pageView(c: Ctx): Promise<PublicPage> {
  const row = await pageOf(c)
  const content = PageContent.parse(row?.content ?? {})
  const branch = await getBranch(c)
  const [brand] = await listBrands(c)
  const offered = await offers(c)
  return {
    branchId: c.branch,
    name: brand?.name ?? branch.name,
    nameAr: brand?.nameAr ?? null,
    branchName: branch.name,
    branchNameAr: branch.nameAr,
    address: branch.address,
    addressAr: branch.addressAr,
    brand: { logoFileId: brand?.logoFileId ?? null, color: brand?.color ?? null },
    coverFileId: content.coverFileId,
    headlineEn: content.headlineEn,
    headlineAr: content.headlineAr,
    aboutEn: content.aboutEn,
    aboutAr: content.aboutAr,
    dineIn: content.dineIn && offered.dineIn,
    delivery: content.delivery && offered.delivery,
    pickup: content.pickup && offered.pickup,
    whatsapp: (normalisePhone(content.whatsapp) ?? content.whatsapp).replace(/\D/g, '') || null,
    phone: content.call ? branch.phone : null,
    extras: await extrasOf(c),
    pictureFileIds: content.pictureFileIds,
    order: [...new Set([...content.order, ...PAGE_PARTS])],
    hours: (await bookingHours(c)).periods.map((p) => ({
      name: p.name,
      nameAr: p.nameAr,
      days: p.days,
      from: p.from,
      to: p.to,
    })),
  }
}

export const showPage = (ctx: PublicCtx, slug: string): Promise<PublicPage> => atPage(ctx, slug, pageView)

export function countVisit(
  ctx: PublicCtx,
  slug: string,
  visit: { source: PageSource; step: PageStep },
): Promise<{ ok: true }> {
  return atPage(ctx, slug, async (c) => {
    await c.tx
      .insertInto('publicpage.visit')
      .values({
        id: c.newId(),
        companyId: c.companyId,
        branchId: c.branch,
        ...visit,
        at: c.now.toISOString(),
      })
      .execute()
    return { ok: true as const }
  })
}

/** The branch an owner asks about, checked: these endpoints act on the whole company. */
function ofBranch(ctx: Ctx, branchId: string): Ctx {
  if (!can(ctx.actor, 'publicpage.manage', branchId)) throw forbidden('publicpage.manage')
  return ctx.inBranch(branchId)
}

async function view(ctx: Ctx): Promise<PageSettingsView> {
  const row = await pageOf(ctx)
  const branch = await getBranch(ctx)
  const [brand] = await listBrands(ctx)
  const since = new Date(ctx.now.getTime() - 30 * DAY).toISOString()
  const { rows: sources } = await sql<PageSettingsView['sources'][number]>`
    select source,
      count(*) filter (where step = 'view')::int as views,
      count(*) filter (where step in ('dine_in', 'delivery', 'pickup'))::int as choices,
      count(*) filter (where step = 'booked')::int as bookings
    from publicpage.visit where branch_id = ${ctx.branch} and at >= ${since}
    group by source order by views desc, source`.execute(ctx.tx)
  const suggestedSlug = slugFrom(brand?.name ?? branch.name)
  return {
    settings: row
      ? { slug: row.slug, published: row.published, content: PageContent.parse(row.content) }
      : null,
    suggestedSlug,
    url: `${ctx.services.guestUrl()}/v/${row?.slug ?? suggestedSlug}`,
    offers: await offers(ctx),
    sources,
  }
}

export const pageSettings = (ctx: Ctx, branchId: string) => view(ofBranch(ctx, branchId))

export async function savePage(ctx: Ctx, branchId: string, page: PageSettings): Promise<PageSettingsView> {
  const here = ofBranch(ctx, branchId)
  // One claim on a name at a time, across all companies.
  await here.lock(`publicpage.slug:${page.slug}`)
  const taken = await withSystem(here.services.side, (tx) =>
    tx
      .selectFrom('publicpage.page')
      .select('branchId')
      .where('slug', '=', page.slug)
      .where('branchId', '!=', branchId)
      .executeTakeFirst(),
  )
  if (taken) throw conflict('page_name_taken', 'This name is already in use')
  const values = { slug: page.slug, published: page.published, content: json(page.content) }
  await here.tx
    .insertInto('publicpage.page')
    .values({
      id: sql<string>`platform.stable_id(${here.companyId}::text, ${branchId}::text, 'public_page')`,
      companyId: here.companyId,
      branchId,
      ...values,
    })
    .onConflict((c) => c.column('branchId').doUpdateSet(values))
    .execute()
  await here.audit('publicpage.saved', {
    entity: 'branch',
    entityId: branchId,
    details: { slug: page.slug, published: page.published },
  })
  await here.live('publicpage')
  return view(here)
}
