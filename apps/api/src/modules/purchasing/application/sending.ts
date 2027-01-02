import { randomBytes, timingSafeEqual } from 'node:crypto'
import { appendFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import type { OrderSend, SendingSettings, SendingState, SupplierOrderView } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import { sql } from 'kysely'
import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken } from '../../../platform/crypto.ts'
import { withSystem } from '../../../platform/db.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { checkAddressAndName, RefusedAddress } from '../../../platform/outside.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import type { Services } from '../../../platform/services.ts'
import { getBranch, getCompany } from '../../identity/index.ts'
import { canMessageSupplier, messageStates, sendSupplierMessage } from '../../inbox/index.ts'
import { orderText } from '../domain/order-message.ts'
import { EmailError, httpEmail, testEmail } from '../infrastructure/email.ts'
import { readerReady } from './drafts.ts'
import { getSupplier } from './suppliers.ts'

/** What the venue needs to know, without the account itself, which stays in the cloud. */
const READY_KEY = 'purchasing.email_ready'
const TEMPLATE_KEY = 'purchasing.whatsapp_template'
const Ready = z.object({ ready: z.boolean(), practice: z.boolean() })

export const testAvailable = (ctx: Ctx) => ctx.services.config.env !== 'production'

const accountOf = (ctx: Ctx) => ctx.tx.selectFrom('purchasing.mailAccount').selectAll().executeTakeFirst()

export async function sendingState(ctx: Ctx): Promise<SendingState> {
  const account = await accountOf(ctx)
  return {
    provider: account?.provider ?? null,
    url: account?.url ?? '',
    fromAddress: account?.fromAddress ?? '',
    fromName: account?.fromName ?? '',
    hasToken: Boolean(account?.sealedToken),
    whatsappTemplate: await ctx.setting(TEMPLATE_KEY, z.string(), ''),
    testAvailable: testAvailable(ctx),
  }
}

export async function saveSending(ctx: Ctx, input: z.output<typeof SendingSettings>): Promise<SendingState> {
  if (input.provider === 'test' && !testAvailable(ctx)) {
    throw invalid('test_sender_off', 'The practice sender is not available on a live system')
  }
  if (input.provider === 'http' && input.url) {
    await checkAddressAndName(input.url).catch((error) => {
      if (!(error instanceof RefusedAddress)) throw error
      throw invalid('address_refused', 'This web address is not allowed')
    })
  }
  await ctx.lock('purchasing.mail_account')
  const before = await accountOf(ctx)
  const values = {
    provider: input.provider,
    url: input.url,
    fromAddress: input.fromAddress,
    fromName: input.fromName,
    sealedToken: input.token ? await ctx.seal(input.token) : (before?.sealedToken ?? null),
  }
  await ctx.tx
    .insertInto('purchasing.mailAccount')
    .values({
      id: sql<string>`platform.stable_id('purchasing.mail_account', ${ctx.companyId}::text)`,
      companyId: ctx.companyId,
      ...values,
    })
    .onConflict((c) => c.column('companyId').doUpdateSet(values))
    .execute()
  const practice = input.provider === 'test'
  const ready = practice || Boolean(values.url && values.fromAddress && values.sealedToken)
  await ctx.saveSetting(READY_KEY, { ready, practice }, null)
  await ctx.saveSetting(TEMPLATE_KEY, input.whatsappTemplate, null)
  await ctx.audit('purchasing.sending_saved', { details: { provider: input.provider } })
  await ctx.live('purchasing', { branchId: null })
  return sendingState(ctx)
}

export async function channels(ctx: Ctx): Promise<{ email: boolean; whatsapp: boolean; reader: boolean }> {
  const { ready, practice } = await ctx.setting(READY_KEY, Ready, { ready: false, practice: false })
  return {
    email: ready && (!practice || testAvailable(ctx)),
    whatsapp: await canMessageSupplier(ctx),
    reader: await readerReady(ctx),
  }
}

/** The link carries which send it is and a secret only its receiver has. */
const linkOf = (ctx: Ctx, id: string, key: string) => `${ctx.services.guestUrl()}/supplier-order/${id}.${key}`

/** Queues an order for the supplier. A second tap while the first is still on its way adds nothing. */
export async function queueSend(ctx: Ctx, orderId: string, channel: 'email' | 'whatsapp'): Promise<void> {
  const order = await ctx.tx
    .selectFrom('purchasing.order')
    .select(['id', 'number', 'status', 'supplierId', 'expectedOn', 'note'])
    .where('id', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!order) throw notFound('Order')
  if (!['approved', 'sent', 'partly_received'].includes(order.status)) {
    throw invalid('send_state', 'This order cannot be sent now')
  }
  const open = (await sendsOf(ctx, [order.id])).get(order.id) ?? []
  if (open.some((s) => s.channel === channel && (s.status === 'queued' || s.status === 'sending'))) return
  if (!(await channels(ctx))[channel]) {
    throw invalid('send_not_connected', 'This way of sending is not set up yet')
  }
  const supplier = await getSupplier(ctx, order.supplierId)
  const recipient = channel === 'email' ? supplier.email : normalisePhone(supplier.phone ?? '')
  if (!recipient) {
    throw invalid(
      channel === 'email' ? 'supplier_no_email' : 'supplier_no_phone',
      channel === 'email' ? 'Add the email of this supplier first' : 'Add the phone of this supplier first',
    )
  }
  const lines = await ctx.tx
    .selectFrom('purchasing.orderLine')
    .select(['ingredientName', 'ingredientNameAr', 'packName', 'packs'])
    .where('orderId', '=', order.id)
    .orderBy('position')
    .execute()
  const id = ctx.newId()
  const key = randomBytes(18).toString('base64url')
  const company = await getCompany(ctx)
  const language = supplier.orderLanguage
  const link = linkOf(ctx, id, key)
  const text = orderText({
    language,
    supplier: (language === 'ar' && supplier.nameAr) || supplier.name,
    number: order.number,
    company: company.name,
    branch: (await getBranch(ctx)).name,
    lines: lines.map((l) => ({
      name: (language === 'ar' && l.ingredientNameAr) || l.ingredientName,
      packName: l.packName,
      packs: l.packs,
    })),
    expectedOn: order.expectedOn,
    note: order.note,
    link,
  })
  let messageId: string | null = null
  if (channel === 'whatsapp') {
    const template = await ctx.setting(TEMPLATE_KEY, z.string(), '')
    messageId = await sendSupplierMessage(ctx, {
      phone: recipient,
      name: supplier.name,
      text: text.body,
      dedupeKey: `order:${id}`,
      secret: `${id}.${key}`,
      template: template
        ? {
            name: template,
            language,
            values: [supplier.name, String(order.number), company.name, link],
          }
        : undefined,
    })
  }
  await ctx.tx
    .insertInto('purchasing.orderSend')
    .values({
      id,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      branchId: ctx.branch,
      orderId: order.id,
      channel,
      recipient,
      subject: text.subject,
      sealedBody: channel === 'email' ? await ctx.seal(text.body) : null,
      status: 'queued',
      linkHash: hashToken(key),
      messageId,
      sentBy: ctx.actor.name,
    })
    .execute()
  if (order.status === 'approved') {
    await ctx.tx.updateTable('purchasing.order').set({ status: 'sent' }).where('id', '=', order.id).execute()
  }
  await ctx.audit('purchasing.order_send', {
    entity: 'order',
    entityId: order.id,
    details: { channel, recipient },
  })
  await ctx.live('purchasing')
}

/** Every try for these orders, newest first. A WhatsApp one takes its state from the inbox. */
export async function sendsOf(ctx: Ctx, orderIds: readonly string[]): Promise<Map<string, OrderSend[]>> {
  if (orderIds.length === 0) return new Map()
  const rows = await ctx.tx
    .selectFrom('purchasing.orderSend')
    .selectAll()
    .where('orderId', 'in', [...orderIds])
    .orderBy('createdAt', 'desc')
    .orderBy('id', 'desc')
    .execute()
  const messages = await messageStates(
    ctx,
    rows.flatMap((r) => (r.messageId ? [r.messageId] : [])),
  )
  return new Map(
    [...Map.groupBy(rows, (r) => r.orderId)].map(([orderId, sends]) => [
      orderId,
      sends.map((r) => {
        const message = r.messageId ? messages.get(r.messageId) : undefined
        return {
          id: r.id,
          channel: r.channel,
          recipient: r.recipient,
          status: message?.status ?? r.status,
          problem: message?.problem ?? r.problem,
          at: r.createdAt,
          openedAt: r.openedAt,
          confirmedAt: r.confirmedAt,
        }
      }),
    ]),
  )
}

const STALE_MS = 10 * 60_000

/** Takes the oldest waiting email, sends it outside any transaction, and writes down what happened. */
async function deliverNextEmail(services: Services): Promise<boolean> {
  const now = services.clock.now()
  const claimed = await withSystem(services.db, async (tx) => {
    const row = await tx
      .selectFrom('purchasing.orderSend')
      .select(['id', 'companyId', 'branchId'])
      .where('channel', '=', 'email')
      .where('status', '=', 'queued')
      .orderBy('createdAt')
      .limit(1)
      .forUpdate()
      .skipLocked()
      .executeTakeFirst()
    if (!row) return null
    await tx
      .updateTable('purchasing.orderSend')
      .set({ status: 'sending', claimedAt: now.toISOString() })
      .where('id', '=', row.id)
      .execute()
    return row
  })
  if (!claimed) return false
  const who = { companyId: claimed.companyId, branchId: claimed.branchId, actor: SYSTEM_ACTOR }
  const finish = (status: 'sent' | 'failed', problem: string | null) =>
    runAs(services, who, async (ctx) => {
      await ctx.tx
        .updateTable('purchasing.orderSend')
        .set({ status, problem, sealedBody: null })
        .where('id', '=', claimed.id)
        .where('status', '=', 'sending')
        .execute()
      await ctx.live('purchasing')
    })
  try {
    const plan = await runAs(services, who, async (ctx) => {
      const send = await ctx.tx
        .selectFrom('purchasing.orderSend')
        .select(['recipient', 'subject', 'sealedBody'])
        .where('id', '=', claimed.id)
        .executeTakeFirstOrThrow()
      const account = await accountOf(ctx)
      if (!account || (account.provider === 'test' && !testAvailable(ctx))) return null
      const [token = ''] = await ctx.unseal(account.sealedToken ? [account.sealedToken] : [])
      const [body = ''] = await ctx.unseal(send.sealedBody ? [send.sealedBody] : [])
      return {
        practice: account.provider === 'test',
        sender: account.provider === 'test' ? testEmail : httpEmail({ url: account.url, token }),
        email: {
          to: send.recipient,
          from: account.fromAddress,
          fromName: account.fromName,
          subject: send.subject,
          text: body,
        },
      }
    })
    if (!plan) {
      await finish('failed', 'not_connected')
      return true
    }
    await plan.sender.send(plan.email)
    // The practice sender delivers nothing, so what it was given is put where a person trying it out can read it.
    if (plan.practice) {
      const file = path.join(services.config.dataDir, 'practice-mail.log')
      await mkdir(services.config.dataDir, { recursive: true })
      await appendFile(file, `${JSON.stringify(plan.email)}\n`)
    }
    await finish('sent', null)
  } catch (error) {
    services.log.warn({ err: error, send: claimed.id }, 'An order could not be emailed')
    const problem =
      error instanceof EmailError
        ? `provider:${error.code}`
        : error instanceof RefusedAddress
          ? 'address_refused'
          : 'unknown_outcome'
    await finish('failed', problem)
  }
  return true
}

/** Sends the emails that wait, if this server is the one that sends: the cloud, or a venue that has none. */
export async function deliverOrderEmails(services: Services): Promise<void> {
  if (await followsCloud(services)) return
  // One that was taken and never reported back may or may not have left: a person decides.
  await withSystem(services.db, (tx) =>
    tx
      .updateTable('purchasing.orderSend')
      .set({ status: 'failed', problem: 'unknown_outcome', sealedBody: null })
      .where('status', '=', 'sending')
      .where('claimedAt', '<', new Date(services.clock.now().getTime() - STALE_MS).toISOString())
      .execute(),
  )
  for (let i = 0; i < 100; i++) {
    if (!(await deliverNextEmail(services))) break
  }
}

/** Keeps sending while the server runs. `more` is the other work that waits for an outside service. */
export function startOrderEmails(
  services: Services,
  more: (services: Services) => Promise<void>,
  everyMs = 2_000,
): () => Promise<void> {
  let running = true
  let timer: NodeJS.Timeout | undefined
  let current: Promise<void> = Promise.resolve()
  const round = () => {
    current = deliverOrderEmails(services)
      .then(() => more(services))
      .catch((error) =>
        services.log.error({ err: error }, 'Sending orders or reading bills stopped for a moment'),
      )
      .finally(() => {
        if (running) timer = setTimeout(round, everyMs)
      })
  }
  round()
  return async () => {
    running = false
    clearTimeout(timer)
    await current
  }
}

/** Runs work for whoever holds the link of one send. Anything else is not found. */
async function byLink<T>(
  ctx: PublicCtx,
  token: string,
  work: (c: Ctx, sendId: string) => Promise<T>,
): Promise<T> {
  const [id = '', key = ''] = token.split('.')
  const row = z.uuid().safeParse(id).success
    ? await withSystem(ctx.services.db, (tx) =>
        tx
          .selectFrom('purchasing.orderSend')
          .select(['companyId', 'branchId', 'linkHash'])
          .where('id', '=', id)
          .executeTakeFirst(),
      )
    : undefined
  const [expected, actual] = [Buffer.from(row?.linkHash ?? ''), Buffer.from(hashToken(key))]
  if (!row || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw notFound('Order')
  }
  const actor = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Supplier' }
  return runAs(ctx.services, { companyId: row.companyId, branchId: row.branchId, actor }, (c) => work(c, id))
}

async function viewOf(ctx: Ctx, sendId: string): Promise<SupplierOrderView> {
  const row = await ctx.tx
    .selectFrom('purchasing.orderSend as s')
    .innerJoin('purchasing.order as o', 'o.id', 's.orderId')
    .innerJoin('purchasing.supplier as p', 'p.id', 'o.supplierId')
    .select([
      'o.id as orderId',
      'o.number',
      'o.status',
      'o.expectedOn',
      'o.note',
      'p.name as supplierName',
      'p.nameAr as supplierNameAr',
      'p.orderLanguage',
      's.confirmedAt',
    ])
    .where('s.id', '=', sendId)
    .executeTakeFirstOrThrow()
  const language = row.orderLanguage
  const lines = await ctx.tx
    .selectFrom('purchasing.orderLine')
    .select(['ingredientName', 'ingredientNameAr', 'packName', 'packs'])
    .where('orderId', '=', row.orderId)
    .orderBy('position')
    .execute()
  return {
    number: row.number,
    companyName: (await getCompany(ctx)).name,
    branchName: (await getBranch(ctx)).name,
    supplierName: (language === 'ar' && row.supplierNameAr) || row.supplierName,
    language,
    expectedOn: row.expectedOn,
    note: row.note,
    cancelled: row.status === 'cancelled',
    confirmedAt: row.confirmedAt,
    lines: lines.map((l) => ({
      name: (language === 'ar' && l.ingredientNameAr) || l.ingredientName,
      packName: l.packName,
      packs: l.packs,
    })),
  }
}

export const openSupplierOrder = (ctx: PublicCtx, token: string) =>
  byLink(ctx, token, async (c, id) => {
    await c.tx
      .updateTable('purchasing.orderSend')
      .set({ openedAt: c.now.toISOString() })
      .where('id', '=', id)
      .where('openedAt', 'is', null)
      .execute()
    await c.live('purchasing')
    return viewOf(c, id)
  })

export const confirmSupplierOrder = (ctx: PublicCtx, token: string) =>
  byLink(ctx, token, async (c, id) => {
    const changed = await c.tx
      .updateTable('purchasing.orderSend')
      .set({ confirmedAt: c.now.toISOString() })
      .where('id', '=', id)
      .where('confirmedAt', 'is', null)
      .returning('orderId')
      .executeTakeFirst()
    const view = await viewOf(c, id)
    if (changed && !view.cancelled) {
      await c.notify({
        kind: 'purchasing.order_confirmed',
        params: { number: view.number, supplier: view.supplierName },
        link: '/purchasing/orders',
        permission: 'purchasing.order',
        dedupeKey: `purchasing.confirmed:${changed.orderId}`,
      })
      await c.live('purchasing')
    }
    return view
  })
