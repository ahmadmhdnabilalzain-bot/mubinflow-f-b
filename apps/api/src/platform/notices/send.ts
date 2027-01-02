import { SYSTEM_ACTOR } from '../actor.ts'
import type { Ctx } from '../context.ts'
import { withSystem } from '../db.ts'
import { runAs } from '../http.ts'
import { openMail } from '../mail/account.ts'
import { EmailError } from '../mail/sender.ts'
import { callOutside, RefusedAddress } from '../outside.ts'
import { followsCloud } from '../responsibility.ts'
import type { Services } from '../services.ts'
import { titleOf } from './choices.ts'
import { messengerFor } from './messenger.ts'
import { serverKeys } from './push-key.ts'
import { encryptPush, vapidAuthorization } from './webpush.ts'

/** Posts one encrypted message to a push service. Returns the HTTP status. Tests replace it. */
export type PushTransport = (
  endpoint: string,
  headers: Record<string, string>,
  body: Buffer,
) => Promise<number>

const transports = new WeakMap<Services, PushTransport>()
export const setPushTransport = (services: Services, transport: PushTransport) => {
  transports.set(services, transport)
}
const overTheWire: PushTransport = async (endpoint, headers, body) =>
  (await callOutside(endpoint, { method: 'POST', headers, body, timeoutMs: PUSH_WAIT_MS })).status

// A push service answers at once. An address that only keeps the line open must not hold the others up.
const PUSH_WAIT_MS = 5_000
const MOST_TRIES = 4
const STALE_MS = 10 * 60_000

interface Claimed {
  id: string
  companyId: string
  notificationId: string
  userId: string
  channel: 'push' | 'email' | 'whatsapp'
  attempts: number
}

class TryAgain extends Error {}

async function message(ctx: Ctx, claimed: Claimed) {
  const notice = await ctx.tx
    .selectFrom('platform.notification')
    .select(['kind', 'params', 'link', 'branchId'])
    .where('id', '=', claimed.notificationId)
    .executeTakeFirst()
  const user = await ctx.tx
    .selectFrom('identity.appUser')
    .select(['name', 'email', 'phone', 'language', 'status'])
    .where('id', '=', claimed.userId)
    .executeTakeFirst()
  if (!notice || !user || user.status !== 'active') return null
  const language = user.language === 'ar' ? ('ar' as const) : ('en' as const)
  const branch = notice.branchId
    ? await ctx.tx
        .selectFrom('identity.branch')
        .select(['id', 'name', 'nameAr'])
        .where('id', '=', notice.branchId)
        .executeTakeFirst()
    : await ctx.tx
        .selectFrom('identity.branch')
        .select(['id', 'name', 'nameAr'])
        .where('deletedAt', 'is', null)
        .orderBy('createdAt')
        .limit(1)
        .executeTakeFirst()
  const place = notice.branchId && branch ? (language === 'ar' && branch.nameAr) || branch.name : null
  const params = notice.params as Record<string, unknown>
  const detail = params[language === 'ar' ? 'awayAr' : 'awayEn']
  const fileId = typeof params.fileId === 'string' ? params.fileId : null
  return {
    language,
    user,
    branchId: branch?.id ?? null,
    title: place ? `${titleOf(notice.kind, language)} · ${place}` : titleOf(notice.kind, language),
    detail: typeof detail === 'string' ? detail : null,
    link: `${ctx.services.guestUrl()}${notice.link ?? '/'}`,
    path: notice.link ?? '/',
    fileId,
  }
}

async function push(services: Services, who: Parameters<typeof runAs>[1], claimed: Claimed) {
  const plan = await runAs(services, who, async (ctx) => {
    const found = await message(ctx, claimed)
    const phones = await ctx.tx
      .selectFrom('platform.pushSubscription')
      .selectAll()
      .where('userId', '=', claimed.userId)
      .execute()
    return found && { found, phones }
  })
  if (!plan || plan.phones.length === 0) return 'skipped' as const
  const keys = await serverKeys(services)
  // Only the title: nothing private on a locked screen.
  const payload = Buffer.from(
    JSON.stringify({ title: 'MubinFlow', body: plan.found.title, url: plan.found.path }),
  )
  let sent = 0
  let later = false
  for (const phone of plan.phones) {
    const status = await (transports.get(services) ?? overTheWire)(
      phone.endpoint,
      {
        authorization: vapidAuthorization(
          phone.endpoint,
          keys,
          services.config.publicUrl,
          services.clock.now(),
        ),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: '43200',
      },
      encryptPush(payload, phone),
    )
    if (status >= 200 && status < 300) sent += 1
    // The app was removed or the permission taken back.
    else if (status === 404 || status === 410) {
      await runAs(services, who, (ctx) =>
        ctx.tx.deleteFrom('platform.pushSubscription').where('id', '=', phone.id).execute(),
      )
    } else if (status === 429 || status >= 500) later = true
  }
  if (sent > 0) return 'sent' as const
  if (later) throw new TryAgain()
  return 'skipped' as const
}

async function email(services: Services, who: Parameters<typeof runAs>[1], claimed: Claimed) {
  const plan = await runAs(services, who, async (ctx) => {
    const found = await message(ctx, claimed)
    const mail = await openMail(ctx)
    if (!found?.user.email || !mail) return null
    let attachments: { filename: string; mime: string; contentBase64: string }[] = []
    if (found.fileId) {
      const file = await ctx.tx
        .selectFrom('platform.file')
        .select(['name', 'mime'])
        .where('id', '=', found.fileId)
        .executeTakeFirst()
      if (file) {
        attachments = [
          {
            filename: file.name ?? 'report',
            mime: file.mime,
            contentBase64: (await ctx.services.files.read(found.fileId)).toString('base64'),
          },
        ]
      }
    }
    const open =
      found.language === 'ar' ? 'افتح MubinFlow (يتطلب تسجيل الدخول):' : 'Open MubinFlow (sign-in needed):'
    return {
      sender: mail.sender,
      email: {
        to: found.user.email,
        from: mail.from,
        fromName: mail.fromName,
        subject: found.title,
        text: [found.title, found.detail, `${open} ${found.link}`].filter(Boolean).join('\n\n'),
        ...(attachments.length > 0 ? { attachments } : {}),
      },
    }
  })
  if (!plan) return 'skipped' as const
  await plan.sender.send(plan.email)
  return 'sent' as const
}

/** WhatsApp and text messages are queued in the inbox, which sends them and keeps their state. */
async function whatsapp(services: Services, who: Parameters<typeof runAs>[1], claimed: Claimed) {
  return runAs(services, who, async (ctx) => {
    const found = await message(ctx, claimed)
    const messenger = messengerFor(services)
    if (!found?.user.phone || !found.branchId || !messenger) return 'skipped' as const
    const inBranch = ctx.inBranch(found.branchId)
    if (!(await messenger.ready(inBranch))) return 'skipped' as const
    await messenger.send(inBranch, {
      phone: found.user.phone,
      name: found.user.name,
      language: found.language,
      title: found.title,
      link: found.link,
      key: `${claimed.notificationId}:${claimed.userId}`,
    })
    return 'sent' as const
  })
}

const WAYS = { push, email, whatsapp }

async function claim(services: Services): Promise<Claimed | null> {
  const now = services.clock.now().toISOString()
  return withSystem(services.db, async (tx) => {
    const row = await tx
      .selectFrom('platform.noticeDelivery')
      .select(['id', 'companyId', 'notificationId', 'userId', 'channel', 'attempts'])
      .where('status', '=', 'queued')
      .where('notBefore', '<=', now)
      .orderBy('notBefore')
      .orderBy('id')
      .limit(1)
      .forUpdate()
      .skipLocked()
      .executeTakeFirst()
    if (!row) return null
    await tx
      .updateTable('platform.noticeDelivery')
      .set({ status: 'sending', claimedAt: now })
      .where('id', '=', row.id)
      .execute()
    return row as Claimed
  })
}

/** Sends one waiting message. False when there was none. */
export async function deliverNextNotice(services: Services): Promise<boolean> {
  const claimed = await claim(services)
  if (!claimed) return false
  const who = { companyId: claimed.companyId, actor: SYSTEM_ACTOR }
  const finish = (set: {
    status: 'sent' | 'failed' | 'skipped' | 'queued'
    problem?: string | null
    attempts?: number
    notBefore?: string
  }) =>
    runAs(services, who, (ctx) =>
      ctx.tx.updateTable('platform.noticeDelivery').set(set).where('id', '=', claimed.id).execute(),
    )
  try {
    await finish({ status: await WAYS[claimed.channel](services, who, claimed), problem: null })
  } catch (error) {
    services.log.warn({ err: error, delivery: claimed.id }, 'An alert could not be sent')
    const attempts = claimed.attempts + 1
    const problem =
      error instanceof EmailError
        ? `provider:${error.code}`
        : error instanceof RefusedAddress
          ? 'address_refused'
          : 'unreachable'
    // An email that may have left is not sent again; a push service that is busy is asked again later.
    if (error instanceof TryAgain && attempts < MOST_TRIES) {
      const later = new Date(services.clock.now().getTime() + 2 ** attempts * 60_000).toISOString()
      await finish({ status: 'queued', attempts, notBefore: later })
    } else await finish({ status: 'failed', attempts, problem })
  }
  return true
}

/** One push message to one subscribed browser, with this server's keys. Returns the push service's status. */
export async function sendPush(
  services: Services,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  message: { title: string; body: string; url: string },
): Promise<number> {
  const keys = await serverKeys(services)
  return (transports.get(services) ?? overTheWire)(
    subscription.endpoint,
    {
      authorization: vapidAuthorization(
        subscription.endpoint,
        keys,
        services.config.publicUrl,
        services.clock.now(),
      ),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: '43200',
    },
    encryptPush(Buffer.from(JSON.stringify(message)), subscription.keys),
  )
}

/** Sends what waits, on the one server that sends: the cloud, or a venue that has none. */
export async function deliverNotices(services: Services): Promise<void> {
  if (await followsCloud(services)) return
  await withSystem(services.db, (tx) =>
    tx
      .updateTable('platform.noticeDelivery')
      .set({ status: 'failed', problem: 'unknown_outcome' })
      .where('status', '=', 'sending')
      .where('claimedAt', '<', new Date(services.clock.now().getTime() - STALE_MS).toISOString())
      .execute(),
  )
  for (let i = 0; i < 200; i++) {
    if (!(await deliverNextNotice(services))) break
  }
}

export function startNoticeDelivery(services: Services, everyMs = 2_000): () => Promise<void> {
  let running = true
  let timer: NodeJS.Timeout | undefined
  let current: Promise<void> = Promise.resolve()
  const round = () => {
    current = deliverNotices(services)
      .catch((error) => services.log.error({ err: error }, 'Sending alerts stopped for a moment'))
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
