import type { WebAddress } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import type { Services } from '../../../platform/services.ts'
import { domainProbe } from '../infrastructure/domains.ts'

const ourHost = (services: Services) => new URL(services.config.publicUrl).hostname

const row = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('ordering.webAddress')
    .select(['host', 'verifiedAt'])
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()

/** What the owner adds at their domain company, to show the name is theirs. */
const proof = async (ctx: Ctx, host: string) => ({
  name: `_mubinflow.${host}`,
  value: `mubinflow=${(await ctx.keyedHash(`ordering.web_address:${host}`)).slice(0, 32)}`,
})

async function view(ctx: Ctx, found: WebAddress['found']): Promise<WebAddress> {
  const current = await row(ctx)
  return {
    host: current?.host ?? null,
    verified: Boolean(current?.verifiedAt),
    target: ourHost(ctx.services),
    proof: current ? await proof(ctx, current.host) : null,
    found,
  }
}

export const webAddress = (ctx: Ctx) => view(ctx, null)

export async function saveWebAddress(ctx: Ctx, host: string | null): Promise<WebAddress> {
  if (!host) {
    await ctx.tx.deleteFrom('ordering.webAddress').where('branchId', '=', ctx.branch).execute()
  } else {
    if (host === ourHost(ctx.services)) throw invalid('domain_ours', 'Enter your own web address')
    const current = await row(ctx)
    if (current?.host !== host) {
      await ctx.tx
        .insertInto('ordering.webAddress')
        .values({
          id: sql<string>`platform.stable_id(${ctx.companyId}::text, ${ctx.branch}::text, 'web_address')`,
          companyId: ctx.companyId,
          branchId: ctx.branch,
          host,
        })
        .onConflict((c) => c.column('branchId').doUpdateSet({ host, verifiedAt: null }))
        .execute()
    }
  }
  await ctx.audit('ordering.web_address_set', { entity: 'branch', entityId: ctx.branch, details: { host } })
  return view(ctx, null)
}

/** Looks the address up now. It starts working when it is theirs and points here, and stops when it no longer is. */
export async function checkWebAddress(ctx: Ctx): Promise<WebAddress> {
  const current = await row(ctx)
  if (!current) throw invalid('domain_missing', 'Enter your web address first')
  const probe = domainProbe(ctx.services)
  const wanted = await proof(ctx, current.host)
  const [records, theirs, ours] = await Promise.all([
    probe.text(wanted.name),
    probe.addresses(current.host),
    probe.addresses(ourHost(ctx.services)),
  ])
  const owned = records.includes(wanted.value)
  const pointsHere = theirs.length > 0 && theirs.every((a) => ours.includes(a))
  const verified = owned && pointsHere
  if (verified) {
    const taken = await withSystem(ctx.services.side, (tx) =>
      tx
        .selectFrom('ordering.webAddress')
        .select('branchId')
        .where('host', '=', current.host)
        .where('verifiedAt', 'is not', null)
        .where('branchId', '!=', ctx.branch)
        .executeTakeFirst(),
    )
    if (taken) throw conflict('domain_taken', 'Another branch already uses this address')
  }
  await ctx.tx
    .updateTable('ordering.webAddress')
    .set({ verifiedAt: verified ? ctx.now.toISOString() : null })
    .where('branchId', '=', ctx.branch)
    .execute()
  return view(ctx, { owned, pointsHere, secure: verified && (await probe.secure(current.host)) })
}

/** The start of every link sent to this branch's guests: its own web address once proved, else ours. */
export async function guestBase(ctx: Ctx): Promise<string> {
  const own = await row(ctx)
  return own?.verifiedAt ? `https://${own.host}` : ctx.services.guestUrl()
}

/** The branch a verified address belongs to. */
export async function branchOfHost(services: Services, host: string): Promise<string | null> {
  if (host === ourHost(services)) return null
  const found = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('ordering.webAddress')
      .select('branchId')
      .where('host', '=', host.toLowerCase())
      .where('verifiedAt', 'is not', null)
      .executeTakeFirst(),
  )
  return found?.branchId ?? null
}

/** The branches that have a web address of their own, proved. */
export async function branchesWithOwnAddress(services: Services): Promise<string[]> {
  const found = await withSystem(services.db, (tx) =>
    tx.selectFrom('ordering.webAddress').select('branchId').where('verifiedAt', 'is not', null).execute(),
  )
  return found.map((r) => r.branchId)
}

/** What a restaurant's own address shows where our own shows the staff's sign-in. */
export async function ownAddressPage(services: Services, host: string, path: string): Promise<string | null> {
  const page =
    path === '/' || path === '/menu' || path === '/order' ? 'order' : path === '/book' ? 'book' : null
  if (!page) return null
  const branch = await branchOfHost(services, host)
  return branch ? `/${page}/${branch}` : null
}
