import type { Ctx } from '../../../platform/context.ts'
import { on, onArrival } from '../../../platform/module.ts'
import { runsCompanyWork, runsThisBranch } from '../../../platform/responsibility.ts'
import { sendNewPrices } from './menu-prices.ts'
import { cancelByApp, onCreditNote, onLinesReady, onOrderCancelled, process } from './orders.ts'
import { sendReplies } from './replies.ts'
import { tellAvailability, watchLine } from './setup.ts'

/** Sends, and takes back an order the app says it had cancelled already. */
const send = (ctx: Ctx, appId: string) =>
  sendReplies(ctx, appId, async (here, app, ref) => {
    if (!(await runsThisBranch(here))) return
    const row = await here.tx
      .selectFrom('channels.appOrder')
      .select('id')
      .where('appId', '=', app.id)
      .where('ref', '=', ref)
      .executeTakeFirst()
    if (row) await cancelByApp(here, app, row.id)
  })

/** What arrived from the other server. */
async function afterSync(ctx: Ctx, { table, ids }: { table: string; ids: string[] }): Promise<void> {
  if (table === 'channels.inbound') {
    // A venue gets what the apps sent.
    const rows = await ctx.tx
      .selectFrom('channels.inbound')
      .select(['appId', 'ref', 'branchId'])
      .distinct()
      .where('id', 'in', ids)
      .execute()
    for (const row of rows) {
      const here = ctx.inBranch(row.branchId)
      if (!(await runsThisBranch(here))) continue
      await here.lock(`channels.ref:${row.appId}:${row.ref}`)
      await process(here, row.appId, row.ref)
    }
  } else if (table === 'channels.reply') {
    // The cloud gets what a venue wants an app to hear.
    const rows = await ctx.tx
      .selectFrom('channels.reply')
      .select(['appId', 'branchId'])
      .distinct()
      .where('id', 'in', ids)
      .execute()
    for (const row of rows) await send(ctx.inBranch(row.branchId), row.appId)
  } else if (table === 'catalog.availability' || table === 'catalog.stock_never') {
    if (await runsCompanyWork(ctx)) await tellAvailability(ctx.inBranch(ctx.branch))
  }
}

export const listeners = [
  on('ordering.lines_ready', 'channels.invoice_when_ready', async (ctx, payload) => {
    if (await runsThisBranch(ctx)) await onLinesReady(ctx, payload.orderId)
  }),
  on('ordering.order_cancelled', 'channels.follow_cancellation', async (ctx, payload) => {
    if (await runsThisBranch(ctx)) await onOrderCancelled(ctx, payload.orderId)
  }),
  on('tax.credit_note_issued', 'channels.follow_credit_note', async (ctx, note) => {
    if (await runsThisBranch(ctx)) await onCreditNote(ctx, note)
  }),
  on('channels.reply_queued', 'channels.send_replies', (ctx, payload) => send(ctx, payload.appId)),
  on('catalog.availability_changed', 'channels.tell_sold_out', async (ctx) => {
    if (await runsCompanyWork(ctx)) await tellAvailability(ctx)
  }),
  on('catalog.prices_changed', 'channels.send_new_prices', async (ctx) => {
    if (await runsCompanyWork(ctx)) await sendNewPrices(ctx)
  }),
  onArrival(
    ['channels.inbound', 'channels.reply', 'catalog.availability', 'catalog.stock_never'],
    'channels.after_sync',
    afterSync,
  ),
]

/** Once a minute where the replies are sent: retry, notice what ran out without an event, watch the line. */
export async function everyMinuteCloud(ctx: Ctx): Promise<void> {
  const apps = await ctx.tx
    .selectFrom('channels.app')
    .select(['branchId', 'id'])
    .where('archivedAt', 'is', null)
    .execute()
  for (const branchId of new Set(apps.map((a) => a.branchId))) {
    const here = ctx.inBranch(branchId)
    await watchLine(here)
    await tellAvailability(here)
  }
  const waiting = await ctx.tx
    .selectFrom('channels.reply')
    .select(['appId', 'branchId'])
    .distinct()
    .where('sentAt', 'is', null)
    .execute()
  for (const row of waiting) await send(ctx.inBranch(row.branchId), row.appId)
}
