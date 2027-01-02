import { sql } from 'kysely'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { withSystem } from '../../../platform/db.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { RETRY_MINUTES, signatureHeader } from '../domain/signing.ts'
import { webhookTransport } from '../infrastructure/transport.ts'

/** While one server works on a message, nobody else takes it. */
const LEASE_MINUTES = 2
const AT_A_TIME = 20
const LOOK_EVERY_MS = 5_000

const later = (from: Date, minutes: number) => new Date(from.getTime() + minutes * 60_000).toISOString()

/** Takes one message that is due, so that the sending happens outside any transaction. */
const claim = (services: Services) =>
  withSystem(services.db, async (tx) => {
    const now = services.clock.now()
    const row = await tx
      .selectFrom('integrations.delivery')
      .select(['id', 'companyId', 'webhookId', 'body', 'attempts'])
      .where('state', '=', 'waiting')
      .where('nextAttemptAt', '<=', now.toISOString())
      .orderBy('nextAttemptAt')
      .limit(1)
      .forUpdate()
      .skipLocked()
      .executeTakeFirst()
    if (!row) return null
    await tx
      .updateTable('integrations.delivery')
      .set({ attempts: sql`attempts + 1`, nextAttemptAt: later(now, LEASE_MINUTES) })
      .where('id', '=', row.id)
      .execute()
    return { ...row, attempts: row.attempts + 1 }
  })

async function send(services: Services, claimed: NonNullable<Awaited<ReturnType<typeof claim>>>) {
  const who = { companyId: claimed.companyId, actor: SYSTEM_ACTOR }
  const hook = await runAs(services, who, async (ctx) => {
    const row = await ctx.tx
      .selectFrom('integrations.webhook')
      .select(['url', 'secretSealed', 'active', 'removedAt'])
      .where('id', '=', claimed.webhookId)
      .executeTakeFirst()
    if (!row?.active || row.removedAt) return null
    const [secret = ''] = await ctx.unseal([row.secretSealed])
    return { url: row.url, secret }
  })
  let status: number | null = null
  if (hook) {
    const body = JSON.stringify(claimed.body)
    status = await webhookTransport(services)(
      hook.url,
      {
        'content-type': 'application/json',
        'user-agent': 'MubinFlow-Webhooks/1',
        'mubinflow-signature': signatureHeader(hook.secret, body, services.clock.now()),
      },
      body,
    ).catch(() => null)
  }
  const delivered = status !== null && status >= 200 && status < 300
  const wait = RETRY_MINUTES[claimed.attempts - 1]
  // A paused or removed address gets nothing more.
  const over = !hook || (!delivered && wait === undefined)
  await runAs(services, who, (ctx) =>
    ctx.tx
      .updateTable('integrations.delivery')
      .set({
        state: delivered ? 'delivered' : over ? 'failed' : 'waiting',
        responseCode: status,
        nextAttemptAt: delivered || over ? null : later(services.clock.now(), wait as number),
      })
      .where('id', '=', claimed.id)
      .execute(),
  )
}

/** Sends what is due. Returns how many were tried. */
export async function deliverWebhooks(services: Services): Promise<number> {
  let tried = 0
  for (; tried < AT_A_TIME; tried++) {
    const claimed = await claim(services)
    if (!claimed) break
    await send(services, claimed)
  }
  return tried
}

export async function startWebhookDelivery(services: Services): Promise<() => Promise<void>> {
  let busy: Promise<unknown> = Promise.resolve()
  let running = false
  const timer = setInterval(() => {
    if (running) return
    running = true
    busy = deliverWebhooks(services)
      .catch((error: unknown) => services.log.error({ err: error }, 'Webhooks could not be sent'))
      .finally(() => {
        running = false
      })
  }, LOOK_EVERY_MS)
  return async () => {
    clearInterval(timer)
    await busy
  }
}
