/** Setting up apps, saying whether the branch is open on them, and telling them what is sold out. */
import type { AppInput, DeliveryAppAccount, StoreState } from '@mubinflow/contracts'
import { APP_KEYS } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { newToken } from '../../../platform/crypto.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { MISSING, signTest, tells, testAllowed, testApp } from '../infrastructure/apps.ts'
import { connectionSummary, deliveryCompanyList, saveConnection } from './connections.ts'
import { buildMenu, onApp } from './menu.ts'
import { takeIn } from './orders.ts'
import { queueReply } from './replies.ts'
import { type Account, account, branchAccounts, cutOff, stableId, toAccount } from './shared.ts'

export async function describe(ctx: Ctx, app: Account): Promise<DeliveryAppAccount> {
  const store = await ctx.tx
    .selectFrom('channels.store')
    .select(['state', 'busyMinutes'])
    .where('appId', '=', app.id)
    .executeTakeFirst()
  const problem = await ctx.tx
    .selectFrom('channels.reply')
    .select('lastError')
    .where('appId', '=', app.id)
    .where('sentAt', 'is', null)
    .where('lastError', 'is not', null)
    .limit(1)
    .executeTakeFirst()
  return {
    id: app.id,
    branchId: app.branchId,
    app: app.app,
    name: app.name,
    mode: app.mode as DeliveryAppAccount['mode'],
    storeRef: app.storeRef,
    ...(await connectionSummary(ctx, app.id)),
    vatSeller: app.vatSeller,
    appCompany: app.appCompany,
    rules: app.rules,
    terms: app.terms,
    pricing: app.pricing,
    archived: app.archivedAt !== null,
    store: { state: (store?.state ?? 'open') as StoreState, busyMinutes: store?.busyMinutes ?? null },
    webhookPath: app.mode === 'by_hand' ? null : `/api/channels/webhook/${app.id}`,
    sendProblem: problem?.lastError ?? null,
  }
}

export async function listApps(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('channels.app')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('name')
    .execute()
  return {
    apps: await Promise.all(rows.map((row) => describe(ctx, toAccount(row)))),
    companies: deliveryCompanyList(),
    kinds: APP_KEYS.map((app) => ({ app, missing: MISSING[app] })),
    testAllowed: testAllowed(ctx.services.config),
  }
}

export async function saveApp(ctx: Ctx, id: string, input: z.output<typeof AppInput>): Promise<void> {
  const existing = await ctx.tx
    .selectFrom('channels.app')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (existing && existing.branchId !== ctx.branch) throw notFound('Delivery app')
  if (input.mode === 'test' && !testAllowed(ctx.services.config)) {
    throw invalid('app_test_live', 'The pretend app is not for a live system')
  }
  if (input.vatSeller === 'app' && !input.appCompany) {
    throw invalid('app_company_needed', 'Enter the name, TRN and address of the app company for the invoice')
  }
  const values = {
    app: input.app,
    name: input.name,
    mode: input.mode,
    storeRef: input.storeRef || null,
    vatSeller: input.vatSeller,
    appCompany: input.appCompany ? json(input.appCompany) : null,
    rules: json(input.rules),
    terms: json(input.terms),
    pricing: json(input.pricing),
    archivedAt: input.archived ? (existing?.archivedAt ?? ctx.now.toISOString()) : null,
  }
  if (existing) await ctx.tx.updateTable('channels.app').set(values).where('id', '=', id).execute()
  else {
    await ctx.tx
      .insertInto('channels.app')
      .values({
        ...values,
        id,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        secretSealed: input.mode === 'test' ? await ctx.seal(newToken()) : null,
      })
      .execute()
  }
  if (existing && input.mode === 'test' && !existing.secretSealed) {
    await ctx.tx
      .updateTable('channels.app')
      .set({ secretSealed: await ctx.seal(newToken()) })
      .where('id', '=', id)
      .execute()
  }
  if (input.mode === 'connected') {
    await saveConnection(ctx, id, input.connector, input.fields, existing?.mode === 'connected')
  }
  await ctx.audit('channels.app_saved', {
    entity: 'delivery_app',
    entityId: id,
    details: { app: input.name, mode: input.mode, vatSeller: input.vatSeller, terms: input.terms },
  })
  await ctx.live('channels')
}

export async function newSecret(ctx: Ctx, id: string): Promise<{ secret: string }> {
  await account(ctx, id)
  const secret = newToken()
  await ctx.tx
    .updateTable('channels.app')
    .set({ secretSealed: await ctx.seal(secret) })
    .where('id', '=', id)
    .execute()
  await ctx.audit('channels.secret_changed', { entity: 'delivery_app', entityId: id })
  return { secret }
}

export async function setStore(
  ctx: Ctx,
  appId: string,
  state: StoreState,
  busyMinutes: number | null,
): Promise<void> {
  const app = await account(ctx, appId)
  if (!(await runsThisBranch(ctx)))
    throw conflict('branch_elsewhere', 'This branch takes its orders on its own server')
  await ctx.lock(`channels.store:${appId}`)
  const values = { state, busyMinutes: state === 'busy' ? (busyMinutes ?? 20) : null }
  await ctx.tx
    .insertInto('channels.store')
    .values({
      id: await stableId(ctx, 'store', appId),
      companyId: ctx.companyId,
      branchId: app.branchId,
      appId,
      ...values,
    })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await queueReply(ctx, app, 'store', ctx.now.toISOString(), values)
  await ctx.audit('channels.store_changed', {
    entity: 'delivery_app',
    entityId: appId,
    details: { app: app.name, state },
  })
  await ctx.live('channels')
}

/** Everything of the menu that cannot be had at the moment, by our own ids. */
async function soldOutNow(ctx: Ctx, app: Account): Promise<string[]> {
  const { items } = await buildMenu(ctx, app)
  const out = new Set<string>()
  for (const item of onApp(items)) {
    if (item.soldOut) out.add(item.menuItemId)
    for (const option of item.options) if (option.soldOut) out.add(option.optionId)
  }
  return [...out].sort()
}

/** Their numbers for our dishes, where somebody matched them; ours where the app uses ours. */
async function theirNumbers(ctx: Ctx, app: Account, ids: string[]): Promise<string[]> {
  if (!ids.length) return []
  const matches = await ctx.tx
    .selectFrom('channels.itemMatch')
    .select(['externalId', 'menuItemId'])
    .where('appId', '=', app.id)
    .where('menuItemId', 'in', ids)
    .execute()
  return ids.flatMap((id) => {
    const theirs = matches.filter((m) => m.menuItemId === id).map((m) => m.externalId)
    return theirs.length ? theirs : [id]
  })
}

/**
 * Tells the connected apps of a branch what is sold out, when that changed. Runs where the replies are sent, on what
 * this server knows of the branch; a venue's stock reaches it by sync.
 */
export async function tellAvailability(ctx: Ctx): Promise<void> {
  for (const app of await branchAccounts(ctx)) {
    if (!tells(ctx.services.config, app.mode)) continue
    await ctx.lock(`channels.availability:${app.id}`)
    const id = await stableId(ctx, 'seen', app.id)
    const seen = await ctx.tx
      .selectFrom('channels.appSeen')
      .select('soldOut')
      .where('id', '=', id)
      .executeTakeFirst()
    const now = await soldOutNow(ctx, app)
    const before = (seen?.soldOut ?? []) as string[]
    if (JSON.stringify(before) === JSON.stringify(now)) continue
    const back = before.filter((sold) => !now.includes(sold))
    await queueReply(ctx, app, 'availability', `${ctx.now.toISOString()}:${now.join(',')}`, {
      soldOut: now,
      // The same in the app's own item numbers, with what can be had again.
      skus: { soldOut: await theirNumbers(ctx, app, now), back: await theirNumbers(ctx, app, back) },
    })
    await ctx.tx
      .insertInto('channels.appSeen')
      .values({ id, companyId: ctx.companyId, branchId: app.branchId, appId: app.id, soldOut: json(now) })
      .onConflict((c) => c.column('id').doUpdateSet({ soldOut: json(now) }))
      .execute()
  }
}

/**
 * The cloud's watch over a branch that has its own server: while it cannot be reached, the apps are told the branch is
 * closed; when it is back, they are told what the staff had said last.
 */
export async function watchLine(ctx: Ctx): Promise<void> {
  const lost = await cutOff(ctx)
  for (const app of await branchAccounts(ctx)) {
    if (!tells(ctx.services.config, app.mode) || app.rules.whenCutOff !== 'refuse') continue
    const id = await stableId(ctx, 'seen', app.id)
    const seen = await ctx.tx
      .selectFrom('channels.appSeen')
      .select('cutOffAt')
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst()
    const closed = seen?.cutOffAt ?? null
    if (lost === (closed !== null)) continue
    const at = ctx.now.toISOString()
    const store = await ctx.tx
      .selectFrom('channels.store')
      .select(['state', 'busyMinutes'])
      .where('appId', '=', app.id)
      .executeTakeFirst()
    await queueReply(
      ctx,
      app,
      'store',
      at,
      lost
        ? { state: 'closed', busyMinutes: null }
        : { state: store?.state ?? 'open', busyMinutes: store?.busyMinutes ?? null },
    )
    await ctx.tx
      .insertInto('channels.appSeen')
      .values({
        id,
        companyId: ctx.companyId,
        branchId: app.branchId,
        appId: app.id,
        cutOffAt: lost ? at : null,
      })
      .onConflict((c) => c.column('id').doUpdateSet({ cutOffAt: lost ? at : null }))
      .execute()
    if (lost) {
      await ctx.notify({
        kind: 'channels.cut_off',
        severity: 'critical',
        permission: 'channels.work_orders',
        params: { app: app.name },
        link: '/delivery-apps',
        dedupeKey: `channels.closed:${app.id}:${at}`,
      })
    }
    await ctx.live('channels')
  }
}

/** The pretend app sends an order, signed as a real call would be. */
export async function testOrder(ctx: Ctx, appId: string): Promise<void> {
  const app = await account(ctx, appId)
  if (app.mode !== 'test' || !testAllowed(ctx.services.config))
    throw invalid('app_not_test', 'Only the pretend app can do this')
  const { items } = await buildMenu(ctx, app)
  const dishes = onApp(items).filter((i) => !i.soldOut && i.item.comboSteps.length === 0)
  const first = dishes[0]
  if (!first) throw invalid('app_menu_empty', 'There is nothing on this app’s menu yet')
  const picked = [first, ...dishes.slice(1, 2)]
  const lines = picked.map((dish) => {
    const required = dish.item.groups.flatMap((g) =>
      [...g.options].sort((a, b) => Number(b.isDefault) - Number(a.isDefault)).slice(0, g.min),
    )
    return {
      sku: dish.menuItemId,
      name: dish.name,
      qty: 1,
      unitFils: dish.priceFils,
      options: required.map((o) => ({
        sku: o.id,
        name: o.name,
        qty: 1,
        priceFils: dish.options.find((x) => x.optionId === o.id)?.priceFils ?? 0,
      })),
    }
  })
  const ref = ctx.newId()
  const body = JSON.stringify({
    type: 'order',
    ref,
    code: ref.replaceAll('-', '').slice(-4).toUpperCase(),
    placedAt: ctx.now.toISOString(),
    lines,
    totalFils: lines.reduce((s, l) => s + l.unitFils + l.options.reduce((o, x) => o + x.priceFils, 0), 0),
  })
  const row = await ctx.tx
    .selectFrom('channels.app')
    .select('secretSealed')
    .where('id', '=', appId)
    .executeTakeFirstOrThrow()
  const [secret = ''] = await ctx.unseal([row.secretSealed as string])
  const messages = testApp.read(signTest(secret, body, ctx.now), Buffer.from(body), secret, ctx.now) ?? []
  for (const message of messages) await takeIn(ctx, app, message)
}
