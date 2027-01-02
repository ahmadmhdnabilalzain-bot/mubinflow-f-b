import { MARKETING_HOURS } from '@mubinflow/uae-rules'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { outsideTransport } from '../../../platform/connectors/connector.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { protectFile, saveFile } from '../../../platform/files.ts'
import { runAs } from '../../../platform/http.ts'
import { RefusedAddress } from '../../../platform/outside.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import type { Services } from '../../../platform/services.ts'
import { markMessage } from '../../guests/index.ts'
import { freeUntil } from '../domain/window.ts'
import {
  metaWhatsApp,
  type Outgoing,
  type Provider,
  SendError,
  testProvider,
} from '../infrastructure/providers.ts'
import { smsCompany } from '../infrastructure/sms/registry.ts'
import type { Extra } from './outbox.ts'
import { accountsOf, missingFor } from './settings.ts'
import { isOnDoNotCall } from './texts.ts'

/**
 * Sends what is waiting. Only one server does this: the cloud, or a venue that has none. A message is marked as being
 * sent before it leaves, so that a crash can never send it a second time: one whose answer never came is shown as failed,
 * and a person decides.
 */

const STALE_MS = 10 * 60_000

type AccountRow = Awaited<ReturnType<typeof accountsOf>>[number]

export async function providerOf(ctx: Ctx, account: AccountRow): Promise<Provider> {
  if (account.provider === 'test') return testProvider(account.channel)
  const open = async (sealed: string | null) => (sealed ? ((await ctx.unseal([sealed]))[0] ?? '') : '')
  const accessToken = await open(account.sealedAccessToken)
  const opened = await open(account.sealedFields)
  if (account.channel === 'whatsapp') {
    return metaWhatsApp({ phoneNumberId: account.phoneNumberId, accessToken })
  }
  const company = smsCompany(account.provider)
  if (!company) throw new SendError('unknown_company', 'The company of this account is not known any more')
  const sender = company.connect(
    {
      ...(account.fields as Record<string, string>),
      ...(opened ? (JSON.parse(opened) as Record<string, string>) : {}),
      ...(account.provider === 'http' ? { url: account.url, accessToken } : {}),
    },
    outsideTransport,
  )
  return { send: (m) => sender.send({ to: m.to, text: m.text, sender: m.sender ?? '' }) }
}

interface Ready {
  channel: 'whatsapp' | 'sms'
  provider: Provider
  message: Outgoing
}

type Plan = Ready | { stop: 'failed' | 'skipped' | 'expired'; problem: string }

/** The template with what was kept encrypted put back, just before it leaves. */
async function withSecret(ctx: Ctx, extra: Extra) {
  const { template, sealedSecret } = extra
  if (!template || !sealedSecret) return template
  const [secret = ''] = await ctx.unseal([sealedSecret])
  return { ...template, values: template.values.map((value) => value.replaceAll('{secret}', secret)) }
}

/** Decides how a claimed message leaves, or why it does not. */
async function planSend(ctx: Ctx, id: string): Promise<Plan> {
  const m = await ctx.tx
    .selectFrom('inbox.message as m')
    .innerJoin('inbox.thread as t', 't.id', 'm.threadId')
    .select([
      'm.threadId',
      'm.branchId',
      'm.channel',
      'm.body',
      'm.sealedBody',
      'm.extra',
      'm.marketing',
      'm.expiresAt',
      't.phone',
    ])
    .where('m.id', '=', id)
    .executeTakeFirstOrThrow()
  if (m.expiresAt && Date.parse(m.expiresAt) <= ctx.now.getTime())
    return { stop: 'expired', problem: 'too_late' }

  if (m.marketing) {
    if (await isOnDoNotCall(ctx, m.phone)) return { stop: 'skipped', problem: 'do_not_call' }
    const clock = new Date(ctx.now.getTime() + 4 * 3_600_000).toISOString().slice(11, 16)
    if (clock < MARKETING_HOURS.outer.from || clock >= MARKETING_HOURS.outer.to) {
      return { stop: 'skipped', problem: 'outside_hours' }
    }
  }

  const accounts = (await accountsOf(ctx, m.branchId)).filter((a) => missingFor(ctx, a).length === 0)
  const whatsapp = accounts.find((a) => a.channel === 'whatsapp')
  const sms = accounts.find((a) => a.channel === 'sms')
  const extra = m.extra as Extra
  const text = m.sealedBody ? ((await ctx.unseal([m.sealedBody]))[0] ?? '') : m.body
  const byOwnAccord = m.channel === 'sms' && sms

  if (whatsapp && !byOwnAccord) {
    const last = await ctx.tx
      .selectFrom('inbox.message')
      .select('at')
      .where('threadId', '=', m.threadId)
      .where('channel', '=', 'whatsapp')
      .where('direction', '=', 'in')
      .orderBy('at', 'desc')
      .limit(1)
      .executeTakeFirst()
    const open = freeUntil(last?.at ?? null, ctx.now) !== null
    if (open || extra.template) {
      return {
        channel: 'whatsapp',
        provider: await providerOf(ctx, whatsapp),
        message: {
          to: m.phone,
          text,
          ...(open
            ? { choices: extra.choices, listLabel: extra.listLabel }
            : { template: await withSecret(ctx, extra) }),
        },
      }
    }
    if (!sms) return { stop: 'failed', problem: 'window_closed' }
  }
  if (!sms) return { stop: 'failed', problem: 'not_connected' }
  // TDRA: marketing texts come from a sender name that starts with "AD-".
  const sender = m.marketing ? `AD-${sms.senderId}`.slice(0, 11) : sms.senderId
  return { channel: 'sms', provider: await providerOf(ctx, sms), message: { to: m.phone, text, sender } }
}

async function finish(
  ctx: Ctx,
  id: string,
  result: {
    status: 'sent' | 'failed' | 'skipped' | 'expired'
    problem?: string
    providerId?: string
    channel?: 'whatsapp' | 'sms'
  },
): Promise<void> {
  const row = await ctx.tx
    .updateTable('inbox.message')
    .set({
      status: result.status,
      problem: result.problem ?? null,
      providerId: result.providerId ?? null,
      ...(result.channel ? { channel: result.channel } : {}),
    })
    .where('id', '=', id)
    .where('status', 'in', ['queued', 'sending'])
    .returning(['threadId', 'branchId', 'campaignMessageId'])
    .executeTakeFirst()
  if (!row) return
  if (row.campaignMessageId) {
    await markMessage(ctx, row.campaignMessageId, result.status === 'sent' ? 'sent' : 'failed')
  }
  await ctx.live('inbox', { id: row.threadId, branchId: row.branchId })
}

const as = (companyId: string) => ({ companyId, actor: SYSTEM_ACTOR })

/** Takes the oldest waiting message for itself. */
async function claim(services: Services): Promise<{ id: string; companyId: string } | null> {
  const now = services.clock.now().toISOString()
  return withSystem(services.db, async (tx) => {
    const row = await tx
      .selectFrom('inbox.message')
      .select(['id', 'companyId'])
      .where('status', '=', 'queued')
      .orderBy('at')
      .orderBy('id')
      .limit(1)
      .forUpdate()
      .skipLocked()
      .executeTakeFirst()
    if (!row) return null
    await tx
      .updateTable('inbox.message')
      .set({ status: 'sending', claimedAt: now })
      .where('id', '=', row.id)
      .execute()
    return row
  })
}

/** Sends one waiting message. False when there was none. */
export async function deliverNext(services: Services): Promise<boolean> {
  const row = await claim(services)
  if (!row) return false
  const who = as(row.companyId)
  try {
    const plan = await runAs(services, who, (ctx) => planSend(ctx, row.id))
    if ('stop' in plan) {
      await runAs(services, who, (ctx) => finish(ctx, row.id, { status: plan.stop, problem: plan.problem }))
      return true
    }
    // Outside any transaction: a slow provider holds nothing up.
    const { providerId } = await plan.provider.send(plan.message)
    await runAs(services, who, (ctx) =>
      finish(ctx, row.id, { status: 'sent', providerId, channel: plan.channel }),
    )
  } catch (error) {
    services.log.warn({ err: error, message: row.id }, 'A message could not be sent')
    const problem =
      error instanceof SendError
        ? `provider:${error.code}`
        : error instanceof RefusedAddress
          ? 'address_refused'
          : 'unknown_outcome'
    await runAs(services, who, (ctx) => finish(ctx, row.id, { status: 'failed', problem }))
  }
  return true
}

/** Fetches pictures and files guests sent. */
async function fetchMedia(services: Services): Promise<void> {
  const waiting = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('inbox.message')
      .select(['id', 'companyId', 'branchId', 'threadId', 'mediaRef'])
      .where('mediaRef', 'is not', null)
      .where('fileId', 'is', null)
      .where('problem', 'is', null)
      .limit(5)
      .execute(),
  )
  for (const row of waiting) {
    const who = as(row.companyId)
    try {
      const account = await runAs(services, who, async (ctx) => {
        const found = (await accountsOf(ctx, row.branchId)).find((a) => a.channel === 'whatsapp')
        return found ? providerOf(ctx, found) : null
      })
      const media = await account?.media?.(row.mediaRef ?? '')
      await runAs(services, who, async (ctx) => {
        if (!media) {
          await ctx.tx
            .updateTable('inbox.message')
            .set({ problem: 'no_media' })
            .where('id', '=', row.id)
            .execute()
          return
        }
        const file = await saveFile(ctx, {
          data: media.data,
          mime: media.mime.split(';')[0] ?? media.mime,
          name: null,
          origin: 'document',
          attribution: null,
          isPublic: false,
        })
        await protectFile(ctx, file.id, 'inbox.view')
        await ctx.tx
          .updateTable('inbox.message')
          .set({ fileId: file.id, fileMime: file.mime })
          .where('id', '=', row.id)
          .execute()
        await ctx.live('inbox', { id: row.threadId, branchId: row.branchId })
      })
    } catch (error) {
      services.log.warn({ err: error, message: row.id }, 'A picture could not be fetched')
      await runAs(services, who, async (ctx) => {
        await ctx.tx
          .updateTable('inbox.message')
          .set({ problem: 'no_media' })
          .where('id', '=', row.id)
          .execute()
      })
    }
  }
}

/** Gives up on messages that were taken and never reported back, as after a crash. */
async function releaseStale(services: Services): Promise<void> {
  const before = new Date(services.clock.now().getTime() - STALE_MS).toISOString()
  await withSystem(services.db, (tx) =>
    tx
      .updateTable('inbox.message')
      .set({ status: 'failed', problem: 'unknown_outcome' })
      .where('status', '=', 'sending')
      .where('claimedAt', '<', before)
      .execute(),
  )
}

/** Everything that is waiting to leave or to be fetched, if this server is the one that does it. */
export async function deliverOutbox(services: Services): Promise<void> {
  if (await followsCloud(services)) return
  await releaseStale(services)
  for (let i = 0; i < 200; i++) {
    if (!(await deliverNext(services))) break
  }
  await fetchMedia(services)
}

/** Keeps sending while the server runs. */
export function startDelivery(services: Services, everyMs = 1_500): () => Promise<void> {
  let running = true
  let timer: NodeJS.Timeout | undefined
  let current: Promise<void> = Promise.resolve()
  const round = () => {
    current = deliverOutbox(services)
      .catch((error) => services.log.error({ err: error }, 'Sending messages stopped for a moment'))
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
