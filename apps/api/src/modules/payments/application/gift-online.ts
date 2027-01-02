import type {
  GiftOrderInput,
  GiftOrderStatus,
  GiftPage,
  GiftPageSettings,
  WalletLinks,
} from '@mubinflow/contracts'
import { GIFT_ONLINE } from '@mubinflow/contracts'
import { formatAed, normalisePhone } from '@mubinflow/core'
import type { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { walletLinks } from '../../../platform/wallet/index.ts'
import { codeForSale, issue } from '../../guests/index.ts'
import { assertSelling, getBranch, listBrands } from '../../identity/index.ts'
import { giftCardSender } from '../infrastructure/gift-sender.ts'
import { activeAccount } from './account.ts'
import type { AttemptRow } from './attempts.ts'
import { onlinePayment, startOnlinePayment } from './online.ts'

/** How long the buyer's own page still shows the code, in case the message did not arrive. */
const SHOWN_FOR_MS = 24 * 60 * 60_000

const canSendGiftCards = async (ctx: Ctx) => (await giftCardSender(ctx)?.ready(ctx)) ?? false

const isOnline = async (ctx: Ctx) =>
  (
    await ctx.tx
      .selectFrom('payments.giftPage')
      .select('online')
      .where('branchId', '=', ctx.branch)
      .executeTakeFirst()
  )?.online ?? false

export async function giftPageSettings(ctx: Ctx): Promise<GiftPageSettings> {
  return {
    online: await isOnline(ctx),
    url: `${ctx.services.guestUrl()}/gift-card/${ctx.branch}`,
    payable: !!(await activeAccount(ctx)),
    canSend: await canSendGiftCards(ctx),
  }
}

export async function saveGiftPage(ctx: Ctx, input: { online: boolean }): Promise<GiftPageSettings> {
  if (input.online) {
    if (!(await activeAccount(ctx))) throw invalid('online_payments_off', 'Online payment is not set up')
    if (!(await canSendGiftCards(ctx))) {
      throw invalid('no_text_messages', 'Connect text messages first, so that the code can be sent')
    }
  }
  await ctx.tx
    .insertInto('payments.giftPage')
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId: ctx.branch, ...input })
    .onConflict((c) => c.columns(['companyId', 'branchId']).doUpdateSet(input))
    .execute()
  await ctx.audit('payments.gift_page_saved', { details: { online: input.online } })
  await ctx.live('payments')
  return giftPageSettings(ctx)
}

/** Runs for a guest in the company that owns the branch. A branch without the page looks like no page at all. */
async function forGuest<T>(ctx: PublicCtx, branchId: string, work: (c: Ctx) => Promise<T>): Promise<T> {
  const row = await withSystem(ctx.services.db, (tx) =>
    tx
      .selectFrom('payments.giftPage')
      .select('companyId')
      .where('branchId', '=', branchId)
      .executeTakeFirst(),
  )
  if (!row) throw notFound('Gift card page')
  const actor = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Online gift card' }
  return runAs(ctx.services, { companyId: row.companyId, branchId, actor }, work)
}

async function openPage(ctx: Ctx) {
  const branch = await getBranch(ctx, ctx.branch)
  const open =
    branch.status === 'active' &&
    (await isOnline(ctx)) &&
    !!(await activeAccount(ctx)) &&
    (await canSendGiftCards(ctx))
  if (!open) throw notFound('Gift card page')
  return branch
}

export function giftPage(ctx: PublicCtx, branchId: string): Promise<GiftPage> {
  return forGuest(ctx, branchId, async (c) => {
    const branch = await openPage(c)
    const [brand] = await listBrands(c)
    return {
      venueName: brand?.name ?? branch.name,
      venueNameAr: brand?.nameAr ?? null,
      branchName: branch.name,
      branchNameAr: branch.nameAr,
      brand: { logoFileId: brand?.logoFileId ?? null, color: brand?.color ?? null },
      ...GIFT_ONLINE,
    }
  })
}

const orderRow = (ctx: Ctx, id: string) =>
  ctx.tx
    .selectFrom('payments.giftOrder')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()

const orderExists = async (ctx: Ctx, id: string) =>
  (await ctx.tx.selectFrom('payments.giftOrder').select('id').where('id', '=', id).executeTakeFirst()) !==
  undefined

export function buyGiftCard(
  ctx: PublicCtx,
  branchId: string,
  input: z.output<typeof GiftOrderInput>,
): Promise<{ payUrl: string }> {
  return forGuest(ctx, branchId, async (c) => {
    await openPage(c)
    await assertSelling(c)
    const buyerPhone = normalisePhone(input.buyerPhone)
    const friendPhone = normalisePhone(input.friendPhone)
    if (!buyerPhone || !friendPhone) throw invalid('bad_phone', 'Enter a mobile number')
    await c.lock(`payments.gift_order:${input.requestId}`)
    const before = await orderRow(c, input.requestId)
    // Somebody else's purchase: say nothing about it. The same number asked for through another branch is one too.
    const elsewhere = !before && (await orderExists(c, input.requestId))
    if (elsewhere || (before && before.buyerPhone !== buyerPhone)) throw notFound('Gift card')
    if (before?.accountId) throw conflict('check_paid', 'This is already paid')
    const words = {
      amountFils: input.amountFils,
      buyerName: input.buyerName,
      friendName: input.friendName,
      friendPhone,
      note: input.note || null,
      language: input.language,
    }
    await c.tx
      .insertInto('payments.giftOrder')
      .values({
        id: input.requestId,
        companyId: c.companyId,
        branchId: c.branch,
        buyerPhone,
        createdAt: c.now.toISOString(),
        ...words,
      })
      .onConflict((oc) => oc.column('id').doUpdateSet(words))
      .execute()
    const { paymentId, payUrl } = await startOnlinePayment(c, {
      purpose: 'gift_card',
      reference: input.requestId,
      amountFils: input.amountFils,
      tipFils: 0,
      returnPath: `/gift-card/${c.branch}?order=${input.requestId}`,
      language: input.language,
    })
    await c.tx
      .updateTable('payments.giftOrder')
      .set({ paymentId })
      .where('id', '=', input.requestId)
      .execute()
    return { payUrl }
  })
}

export function giftOrderStatus(ctx: PublicCtx, branchId: string, id: string): Promise<GiftOrderStatus> {
  return forGuest(ctx, branchId, async (c) => {
    const before = await c.tx
      .selectFrom('payments.giftOrder')
      .select('paymentId')
      .where('id', '=', id)
      .where('branchId', '=', c.branch)
      .executeTakeFirst()
    if (!before?.paymentId) throw notFound('Gift card')
    // Asks the payment company when nothing has been heard, which may make the card right now.
    const paid = await onlinePayment(c, before.paymentId)
    const order = await orderRow(c, id)
    if (!order) throw notFound('Gift card')
    const recent = c.now.getTime() - Date.parse(order.createdAt) <= SHOWN_FOR_MS
    return {
      state: order.accountId ? 'paid' : paid.state === 'failed' ? 'failed' : 'waiting',
      friendName: order.friendName,
      amountFils: order.amountFils,
      code: order.accountId && recent && order.paymentId ? await codeForSale(c, order.paymentId) : null,
    }
  })
}

/**
 * The money for a gift card has arrived: makes the card and sends the code. Runs once, with the payment, because money
 * already written down is never written again. Says which card the money is for.
 */
export async function makeGiftCard(ctx: Ctx, attempt: AttemptRow): Promise<string> {
  const order = attempt.referenceId ? await orderRow(ctx, attempt.referenceId) : undefined
  const code = await codeForSale(ctx, attempt.id)
  const { id: accountId } = await issue(
    ctx,
    {
      kind: 'gift_card',
      amount: attempt.amountFils,
      paidFils: attempt.amountFils,
      menuItemIds: [],
      label: order?.friendName,
    },
    { origin: 'sold', code },
  )
  if (!order) return accountId
  if (order.friendPhone) {
    const sender = giftCardSender(ctx)
    if (!sender) throw new Error('Nothing is set up to send gift cards')
    await sender.send(ctx, {
      phone: order.friendPhone,
      name: order.friendName,
      from: order.buyerName,
      amount: formatAed(attempt.amountFils),
      code,
      note: order.note ?? '',
      language: order.language as 'en' | 'ar',
      key: attempt.id,
    })
  }
  await ctx.tx
    .updateTable('payments.giftOrder')
    .set({ accountId, paymentId: attempt.id, friendPhone: null })
    .where('id', '=', order.id)
    .execute()
  return accountId
}

/** The card just bought, for the buyer's wallet: only while their own page still shows its code. */
export async function giftWallet(ctx: PublicCtx, branchId: string, id: string): Promise<WalletLinks> {
  const order = await giftOrderStatus(ctx, branchId, id)
  if (!order.code) throw notFound('Gift card')
  const page = await forGuest(ctx, branchId, async (c) => {
    const branch = await getBranch(c, c.branch)
    const [brand] = await listBrands(c)
    const row = await c.tx
      .selectFrom('payments.giftOrder')
      .select('language')
      .where('id', '=', id)
      .executeTakeFirstOrThrow()
    return {
      name: brand?.name ?? branch.name,
      nameAr: brand?.nameAr ?? null,
      color: brand?.color ?? null,
      language: row.language as 'en' | 'ar',
    }
  })
  const ar = page.language === 'ar'
  return walletLinks(
    ctx.services,
    {
      kind: 'gift_card',
      serial: id,
      venue: ar ? (page.nameAr ?? page.name) : page.name,
      title: ar ? 'بطاقة هدية' : 'Gift card',
      language: page.language,
      color: page.color,
      barcode: order.code,
      fields: [
        {
          key: 'amount',
          label: ar ? 'القيمة' : 'Value',
          value: ar ? `${formatAed(order.amountFils)} د.إ` : `AED ${formatAed(order.amountFils)}`,
        },
        { key: 'for', label: ar ? 'إلى' : 'For', value: order.friendName },
      ],
    },
    ctx.now,
  )
}

/** Whether guests can buy a gift card on this branch's page now. */
export const giftCardsOffered = (ctx: Ctx): Promise<boolean> =>
  openPage(ctx).then(
    () => true,
    () => false,
  )
