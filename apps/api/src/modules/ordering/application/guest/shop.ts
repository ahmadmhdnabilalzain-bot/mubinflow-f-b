import {
  type ConsumerNotice,
  type GuestShopInfo,
  type GuestVisit,
  ShopSettings,
  type ShopState,
} from '@mubinflow/contracts'
import { sql } from 'kysely'
import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../../platform/actor.ts'
import { CONSUMER_NOTICE, consumerNotice } from '../../../../platform/consumer.ts'
import type { Ctx } from '../../../../platform/context.ts'
import { json, withSystem } from '../../../../platform/db.ts'
import { invalid, notFound } from '../../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../../platform/http.ts'
import { getBranch, getCompany, listBrands } from '../../../identity/index.ts'
import { onlinePaymentsOn } from '../../../payments/index.ts'
import { openAt, pace } from '../../domain/guest.ts'
import { kitchenFull } from '../pace.ts'
import { appInfo } from './app.ts'
import { guestBrand, lookOf } from './brand.ts'
import { readGuestPass } from './links.ts'
import { startVisit } from './visit.ts'

const shopRow = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('ordering.shop')
    .select(['settings', 'paused', 'busy'])
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()

export async function shopSettings(ctx: Ctx): Promise<ShopSettings & { paused: boolean; busy: boolean }> {
  const row = await shopRow(ctx)
  return {
    ...ShopSettings.parse(row?.settings ?? {}),
    paused: row?.paused ?? false,
    busy: row?.busy ?? false,
  }
}

export async function shopState(ctx: Ctx): Promise<ShopState> {
  return { ...(await shopSettings(ctx)), url: `${ctx.services.guestUrl()}/order/${ctx.branch}` }
}

async function store(
  ctx: Ctx,
  change: { settings?: ShopSettings; paused?: boolean; busy?: boolean },
): Promise<void> {
  const columns = {
    ...(change.settings ? { settings: json(change.settings) } : {}),
    ...(change.paused === undefined ? {} : { paused: change.paused }),
    ...(change.busy === undefined ? {} : { busy: change.busy }),
  }
  await ctx.tx
    .insertInto('ordering.shop')
    .values({
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, ${ctx.branch}::text, 'shop')`,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      settings: json(change.settings ?? ShopSettings.parse({})),
      paused: change.paused ?? false,
      busy: change.busy ?? false,
    })
    .onConflict((c) => c.column('branchId').doUpdateSet(columns))
    .execute()
  await ctx.live('ordering')
  // What the waiters' box of calls shows, which is not read again for every order.
  await ctx.live('ordering.calls')
}

export async function saveShop(ctx: Ctx, settings: ShopSettings): Promise<{ ok: true }> {
  if (settings.enabled && !settings.pickup && !settings.delivery) {
    throw invalid('shop_without_way', 'Offer pick-up, delivery or both')
  }
  if (!settings.location && settings.zones.some((z) => z.radiusKm && !z.outline)) {
    throw invalid('branch_location_needed', 'Say where the branch is, to measure from')
  }
  if (settings.enabled && settings.delivery && settings.zones.length === 0) {
    throw invalid('shop_without_area', 'Name at least one delivery area')
  }
  if (settings.enabled && (settings.payFirstPickup || settings.payFirstDelivery)) {
    if (!(await onlinePaymentsOn(ctx))) {
      throw invalid('online_payments_off', 'Online payment is not set up')
    }
  }
  await store(ctx, { settings })
  await ctx.audit('ordering.shop_changed', {
    entity: 'branch',
    entityId: ctx.branch,
    details: { enabled: settings.enabled },
  })
  return { ok: true }
}

export async function pauseShop(ctx: Ctx, paused: boolean): Promise<{ ok: true }> {
  await store(ctx, { paused })
  await ctx.audit(paused ? 'ordering.shop_paused' : 'ordering.shop_resumed', {
    entity: 'branch',
    entityId: ctx.branch,
  })
  return { ok: true }
}

export async function saveConsumerNotice(ctx: Ctx, notice: ConsumerNotice): Promise<{ ok: true }> {
  await ctx.saveSetting(CONSUMER_NOTICE, notice, ctx.branch)
  await ctx.audit('ordering.consumer_notice_changed', {
    entity: 'branch',
    entityId: ctx.branch,
    details: { minimumChargeFils: notice.minimumChargeFils },
  })
  return { ok: true }
}

/** How a guest can order from home at this branch, whether or not the kitchen is open this minute. */
export async function shopWays(ctx: Ctx): Promise<{ pickup: boolean; delivery: boolean }> {
  const shop = await shopSettings(ctx)
  const on = shop.enabled && (await getBranch(ctx)).status === 'active'
  return { pickup: on && shop.pickup, delivery: on && shop.delivery }
}

/** Where the branch is, as the shop was told. Null where it was not. */
export const shopLocation = async (ctx: Ctx) => (await shopSettings(ctx)).location

/** Slows the shop down instead of stopping it. */
export async function slowShop(ctx: Ctx, busy: boolean): Promise<{ ok: true }> {
  await store(ctx, { busy })
  await ctx.audit(busy ? 'ordering.shop_slowed' : 'ordering.shop_normal', {
    entity: 'branch',
    entityId: ctx.branch,
  })
  return { ok: true }
}

/** Runs work in the branch whose shop an address names. A branch that never set one up has none. */
async function atShop<T>(ctx: PublicCtx, branchId: string, work: (inside: Ctx) => Promise<T>): Promise<T> {
  const row = z.uuid().safeParse(branchId).success
    ? await withSystem(ctx.services.db, (tx) =>
        tx
          .selectFrom('ordering.shop')
          .select('companyId')
          .where('branchId', '=', branchId)
          .executeTakeFirst(),
      )
    : undefined
  if (!row) throw notFound('Shop')
  return runAs(
    ctx.services,
    { companyId: row.companyId, branchId, actor: { ...SYSTEM_ACTOR, kind: 'guest', name: 'Guest' } },
    work,
  )
}

export function shopInfo(ctx: PublicCtx, branchId: string, brandId?: string): Promise<GuestShopInfo> {
  return atShop(ctx, branchId, async (c) => {
    const shop = await shopSettings(c)
    const busy = shop.busy || (await kitchenFull(c))
    const branch = await getBranch(c)
    const company = await getCompany(c)
    const brand =
      (brandId ? (await listBrands(c)).find((b) => b.id === brandId) : undefined) ??
      (await guestBrand(c, { channel: 'web' }))
    return {
      app: await appInfo(c),
      name: brand?.name ?? company.name,
      nameAr: brand?.nameAr ?? null,
      branchName: branch.name,
      branchNameAr: branch.nameAr,
      address: branch.address,
      addressAr: branch.addressAr,
      phone: branch.phone,
      closed:
        !shop.enabled || branch.status !== 'active'
          ? 'off'
          : shop.paused
            ? 'paused'
            : openAt(shop, c.now)
              ? null
              : 'hours',
      pickup: shop.pickup,
      delivery: shop.delivery,
      zones: shop.delivery ? shop.zones : [],
      location: shop.delivery ? shop.location : null,
      leadMinutes: pace(shop, busy).leadMinutes,
      busy,
      openFrom: shop.openFrom,
      openTo: shop.openTo,
      payFirst: { pickup: shop.payFirstPickup, delivery: shop.payFirstDelivery },
      brand: lookOf(brand),
      coverFileId: shop.coverFileId,
      legalName: company.legalName,
      tradeLicenceNo: branch.tradeLicenceNo ?? company.tradeLicenceNo,
      email: branch.email,
      notice: await consumerNotice(c),
    }
  })
}

export function shopStart(ctx: PublicCtx, branchId: string, key?: string): Promise<GuestVisit> {
  return atShop(ctx, branchId, async (c) => {
    if (!(await shopSettings(c)).enabled) throw notFound('Shop')
    // A link too old to say who they are still opens the shop.
    const guestId = key ? ((await readGuestPass(c, key)) ?? undefined) : undefined
    return startVisit(
      c,
      { place: 'shop', tableId: null, areaId: null, tableName: null, path: `/order/${branchId}`, guestId },
      ctx,
    )
  })
}
