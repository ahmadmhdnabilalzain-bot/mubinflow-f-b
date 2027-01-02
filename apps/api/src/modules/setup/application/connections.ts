import {
  CONNECTION_KEYS,
  type ConnectionKey,
  type VenueConnection,
  type VenueConnectionState,
} from '@mubinflow/contracts'
import { sql } from 'kysely'
import {
  aiProblem,
  aiSettings,
  saveAiSettings,
  saveOwnKey,
  spentThisMonth,
} from '../../../platform/ai/account.ts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { mailAccount, mailMissing, openMail, removeMailAccount } from '../../../platform/mail/account.ts'
import { pictureService } from '../../catalog/index.ts'
import {
  courierAccounts,
  lastAppOrder,
  lastCourierDelivery,
  listApps,
  saveCourier,
} from '../../channels/index.ts'
import { hardware, lastApprovedSale, removePeripheral, testPeripheral } from '../../devices/index.ts'
import {
  checkWhatsApp,
  lastMessageSent,
  listAccounts,
  listLines,
  removeAccount,
  removeLine,
} from '../../inbox/index.ts'
import { checkKeys, gatewaySettings, lastOnlinePayment, saveGateway } from '../../payments/index.ts'
import { lastSiteBooking, listChannels, saveChannel } from '../../reservations/index.ts'

/**
 * Every account a venue brings, gathered in one place. Each module keeps its own forms and rules: this only reads how
 * each stands, asks the other side where there is something harmless to ask, and takes an account out.
 */

/** What saving each account writes in the activity log, for "who connected it, and when". */
const SAVED_AS: Partial<Record<ConnectionKey, { action: string; channel?: string }>> = {
  payments: { action: 'payments.gateway_saved' },
  card_terminal: { action: 'devices.added' },
  printer: { action: 'devices.added' },
  whatsapp: { action: 'inbox.account_saved', channel: 'whatsapp' },
  sms: { action: 'inbox.account_saved', channel: 'sms' },
  phone: { action: 'inbox.line_added' },
  delivery_apps: { action: 'channels.app_saved' },
  couriers: { action: 'channels.courier_saved' },
  booking_sites: { action: 'reservations.channel_saved' },
  ai: { action: 'ai.settings_saved' },
}

type State = Pick<VenueConnection, 'state' | 'notes' | 'name'> &
  Partial<Pick<VenueConnection, 'canCheck' | 'canDisconnect' | 'webhookUrl' | 'verifyToken'>> & {
    /** When the thing last really happened: a payment, a message, an order. Proof that outlasts a check. */
    provenAt?: string | null
  }

const none = (notes: string[] = []): State => ({ state: 'not_connected', notes, name: null })

const stateFrom = (missing: boolean, tried: boolean): VenueConnectionState =>
  missing ? 'needs_attention' : tried ? 'connected' : 'untried'

async function savedBy(ctx: Ctx, key: ConnectionKey) {
  const saved = SAVED_AS[key]
  if (!saved) return { connectedBy: null, connectedAt: null }
  let query = ctx.tx
    .selectFrom('platform.audit')
    .select(['actorName', 'at'])
    .where('action', '=', saved.action)
    .orderBy('id', 'desc')
    .limit(1)
  if (saved.channel) query = query.where(sql<boolean>`details->>'channel' = ${saved.channel}`)
  const row = await query.executeTakeFirst()
  return { connectedBy: row?.actorName ?? null, connectedAt: row?.at ?? null }
}

const checksOf = async (ctx: Ctx) =>
  new Map(
    (
      await ctx.tx
        .selectFrom('setup.connectionCheck')
        .select(['key', 'ok', 'problem', 'at', 'byName'])
        .where('branchId', '=', ctx.branch)
        .execute()
    ).map((c) => [c.key, { ok: c.ok, problem: c.problem, at: c.at, by: c.byName }]),
  )

const EVER = '1970-01-01T00:00:00Z'

/** When the account was last saved: what happened before says nothing about these keys. */
const savedAt = async (ctx: Ctx, key: ConnectionKey) => (await savedBy(ctx, key)).connectedAt ?? EVER

async function peripherals(ctx: Ctx, kind: 'printer' | 'terminal'): Promise<State> {
  const found = (await hardware(ctx)).peripherals.filter((p) => p.kind === kind)
  if (found.length === 0) return none()
  const real = found.filter((p) => p.connection !== 'test')
  const provenAt =
    kind === 'terminal'
      ? await lastApprovedSale(ctx)
      : (real
          .map((p) => p.lastPrintedAt)
          .filter((at) => at !== null)
          .sort()
          .at(-1) ?? null)
  return {
    provenAt,
    state: stateFrom(
      found.some((p) => p.status !== null && ['cover_open', 'no_paper', 'offline'].includes(p.status)),
      provenAt !== null,
    ),
    notes: real.length === 0 ? ['practice_only'] : [],
    name: found.map((p) => p.name).join(', '),
    canCheck: true,
    canDisconnect: true,
  }
}

const NAMED_FIELDS = new Set(['provider', 'phoneNumberId', 'accessToken', 'appSecret', 'senderId'])

async function messaging(ctx: Ctx, channel: 'whatsapp' | 'sms', checked: boolean): Promise<State> {
  const account = (await listAccounts(ctx, ctx.branch)).items.find((a) => a.channel === channel)
  if (!account) return { ...none(), canCheck: false }
  const practice = account.provider === 'test'
  const provenAt = practice ? null : await lastMessageSent(ctx, channel, await savedAt(ctx, channel))
  return {
    provenAt,
    state: stateFrom(account.missing.length > 0, !practice && (checked || provenAt !== null)),
    notes: [
      // Each company asks for other things: those without words of their own are "keys".
      ...new Set(account.missing.map((m) => (NAMED_FIELDS.has(m) ? `missing_${m}` : 'missing_keys'))),
      ...(practice ? ['practice_only'] : []),
    ],
    name: account.phoneNumberId || account.senderId || account.provider,
    canCheck: channel === 'whatsapp' && !practice && account.missing.length === 0,
    canDisconnect: true,
    webhookUrl: account.webhookUrl,
    verifyToken: account.verifyToken,
  }
}

/** One reading of each, from the module that keeps it. A kind without a real service yet says so. */
const READ: Record<ConnectionKey, (ctx: Ctx, checkedOk: boolean) => Promise<State>> = {
  async payments(ctx, checked) {
    const settings = await gatewaySettings(ctx)
    if (!settings.provider) return none()
    // Neither the built-in pretend company nor a company's practice mode moves money.
    const practice = settings.provider === 'test'
    const real = !practice && !settings.testMode
    const provenAt = real
      ? await lastOnlinePayment(ctx, settings.provider, await savedAt(ctx, 'payments'))
      : null
    return {
      provenAt,
      canCheck: settings.missing.length === 0,
      state: stateFrom(settings.missing.length > 0, real && (checked || provenAt !== null)),
      notes: [
        ...(practice ? ['practice_only'] : []),
        ...(settings.testMode ? ['test_mode'] : []),
        ...(settings.missing.length ? ['missing_keys'] : []),
      ],
      name: settings.provider,
      canDisconnect: true,
      webhookUrl: settings.webhookUrl,
    }
  },
  card_terminal: (ctx) => peripherals(ctx, 'terminal'),
  printer: (ctx) => peripherals(ctx, 'printer'),
  whatsapp: (ctx, checked) => messaging(ctx, 'whatsapp', checked),
  sms: (ctx, checked) => messaging(ctx, 'sms', checked),
  async phone(ctx) {
    const lines = await listLines(ctx)
    if (lines.length === 0) return none()
    return {
      state: lines.some((l) => l.lastHeardAt) ? 'connected' : 'untried',
      notes: lines.some((l) => l.lastHeardAt) ? [] : ['no_call_yet'],
      name: lines.map((l) => l.name).join(', '),
      canDisconnect: true,
      webhookUrl: lines[0]?.url ?? null,
    }
  },
  async delivery_apps(ctx) {
    const { apps } = await listApps(ctx)
    const joined = apps.filter((a) => a.mode === 'connected')
    const typed = apps.filter((a) => a.mode !== 'connected')
    if (joined.length === 0) return none(typed.length ? ['by_hand'] : [])
    const provenAt = await lastAppOrder(ctx)
    return {
      provenAt,
      state: stateFrom(false, provenAt !== null),
      notes: [],
      name: joined.map((a) => a.name).join(', '),
    }
  },
  async couriers(ctx) {
    const active = (await courierAccounts(ctx)).filter((c) => c.active)
    if (active.length === 0) return none()
    const real = active.filter((c) => c.provider !== 'practice')
    const provenAt = await lastCourierDelivery(ctx)
    return {
      provenAt,
      state: stateFrom(
        active.some((c) => !c.usable),
        provenAt !== null,
      ),
      notes: real.length === 0 ? ['practice_only'] : [],
      name: active.map((c) => c.name).join(', '),
      canDisconnect: true,
    }
  },
  async booking_sites(ctx) {
    const on = (await listChannels(ctx)).channels.filter((c) => c.enabled)
    if (on.length === 0) return none()
    const provenAt = await lastSiteBooking(ctx)
    return {
      provenAt,
      state: stateFrom(false, provenAt !== null),
      notes: on.every((c) => c.kind === 'practice') ? ['practice_only'] : [],
      name: on.map((c) => c.name).join(', '),
      canDisconnect: true,
    }
  },
  async email(ctx, checked) {
    const account = await mailAccount(ctx)
    if (!account) return none()
    const practice = account.provider === 'test'
    const missing = mailMissing(account)
    return {
      state: stateFrom(missing, !practice && checked),
      notes: [...(missing ? ['missing_keys'] : []), ...(practice ? ['practice_only'] : [])],
      name: account.fromAddress,
      canCheck: !missing,
      canDisconnect: true,
    }
  },
  // A language model has nothing harmless to ask: it counts as tried once it has answered this month.
  async ai(ctx) {
    const settings = await aiSettings(ctx)
    if (!settings.provider) return none()
    const problem = await aiProblem(ctx)
    const answered = (await spentThisMonth(ctx)).uses.length > 0
    return {
      state: stateFrom(problem !== null, answered),
      notes: [...(problem ? [problem] : []), ...(settings.keySource === 'seller' ? ['seller_key'] : [])],
      name: settings.provider,
      canDisconnect: true,
    }
  },
  einvoice: async () => none(['no_provider_yet']),
  async pictures(ctx) {
    const service = await pictureService(ctx)
    if (!service.enabled) return none()
    const name = service.provider === 'fal' ? 'fal.ai' : 'Google'
    return service.problem
      ? { state: 'needs_attention', notes: ['missing_keys'], name }
      : { state: 'untried', notes: [], name }
  },
}

export async function connections(ctx: Ctx): Promise<VenueConnection[]> {
  const checks = await checksOf(ctx)
  const list: VenueConnection[] = []
  for (const key of CONNECTION_KEYS) {
    const checked = checks.get(key) ?? null
    const { provenAt, ...read } = await READ[key](ctx, checked?.ok === true)
    // An answer that said no stays on show until the other side says yes: to a new question, or by doing the work.
    const refused = checked && !checked.ok && !(provenAt && provenAt > checked.at)
    const state = read.state !== 'not_connected' && refused ? 'needs_attention' : read.state
    list.push({
      key,
      canCheck: false,
      canDisconnect: false,
      webhookUrl: null,
      verifyToken: null,
      templates: [],
      ...read,
      state,
      checked,
      ...(read.state === 'not_connected'
        ? { connectedBy: null, connectedAt: null }
        : await savedBy(ctx, key)),
    })
  }
  return list
}

/** Whether anything of the venue's own is filled in, for the setup guide. */
export async function hasConnection(ctx: Ctx): Promise<boolean> {
  for (const key of CONNECTION_KEYS) {
    if (key !== 'printer' && (await READ[key](ctx, false)).state !== 'not_connected') return true
  }
  return false
}

async function note(ctx: Ctx, key: ConnectionKey, ok: boolean, problem: string | null) {
  const set = { ok, problem, at: ctx.now.toISOString(), byName: ctx.actor.name }
  await ctx.tx
    .insertInto('setup.connectionCheck')
    .values({
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, ${ctx.branch}::text, 'setup.connection', ${key}::text)`,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      key,
      ...set,
    })
    .onConflict((c) => c.columns(['branchId', 'key']).doUpdateSet(set))
    .execute()
  await ctx.audit('setup.connection_checked', { details: { key, ok } })
  await ctx.live('setup')
}

/** Asks for real. A kind with nothing harmless to ask is refused rather than said to work. */
export async function checkConnection(ctx: Ctx, key: ConnectionKey, businessAccountId: string | null) {
  if (key === 'payments') {
    ctx.require('payments.manage')
    const answer = await checkKeys(ctx)
    return note(ctx, key, answer.ok, answer.problem)
  }
  if (key === 'whatsapp') {
    ctx.require('inbox.settings')
    const answer = await checkWhatsApp(ctx, ctx.branch, businessAccountId)
    if (answer.problem === 'nothing') throw invalid('nothing_to_ask', 'Fill the account in first')
    return note(ctx, key, answer.ok, answer.problem)
  }
  if (key === 'printer' || key === 'card_terminal') {
    const kind = key === 'printer' ? 'printer' : 'terminal'
    const found = (await hardware(ctx)).peripherals.filter((p) => p.kind === kind)
    if (found.length === 0) throw invalid('nothing_to_ask', 'Fill the account in first')
    // The answer comes on paper or on the device itself, so nothing is recorded as proven here.
    for (const device of found) await testPeripheral(ctx, device.id)
    return
  }
  if (key === 'email') {
    const mail = await openMail(ctx)
    const me = await ctx.tx
      .selectFrom('identity.appUser')
      .select('email')
      .where('id', '=', ctx.actor.id ?? '')
      .executeTakeFirst()
    if (!mail || !me?.email) throw invalid('nothing_to_ask', 'Fill the account in first')
    const ok = await mail.sender
      .send({
        to: me.email,
        from: mail.from,
        fromName: mail.fromName,
        subject: 'MubinFlow',
        text: 'This message shows that your email account works.',
      })
      .then(
        () => true,
        () => false,
      )
    return note(ctx, key, ok, ok ? null : 'keys')
  }
  throw invalid('nothing_to_ask', 'There is nothing harmless to ask this one')
}

export async function disconnect(ctx: Ctx, key: ConnectionKey): Promise<void> {
  if (key === 'payments') {
    ctx.require('payments.manage')
    await saveGateway(ctx, { provider: null, testMode: false, off: false, fields: {} })
  } else if (key === 'whatsapp' || key === 'sms') {
    await removeAccount(ctx, ctx.branch, key)
  } else if (key === 'phone') {
    ctx.require('inbox.settings')
    for (const line of await listLines(ctx)) await removeLine(ctx, line.id)
  } else if (key === 'printer' || key === 'card_terminal') {
    ctx.require('devices.manage')
    const kind = key === 'printer' ? 'printer' : 'terminal'
    for (const device of (await hardware(ctx)).peripherals.filter((p) => p.kind === kind)) {
      await removePeripheral(ctx, device.id)
    }
  } else if (key === 'email') {
    ctx.require('identity.manage_company')
    await removeMailAccount(ctx)
  } else if (key === 'couriers') {
    ctx.require('channels.manage')
    // Switched off, not forgotten: the keys stay for the day it is switched on again.
    for (const c of (await courierAccounts(ctx)).filter((account) => account.active)) {
      const { id, name, provider, auto, areas, etaMinutes, priority } = c
      await saveCourier(ctx, id, {
        name,
        provider,
        auto,
        areas,
        etaMinutes,
        priority,
        active: false,
        fields: {},
      })
    }
  } else if (key === 'booking_sites') {
    ctx.require('reservations.settings')
    for (const c of (await listChannels(ctx)).channels.filter((channel) => channel.enabled)) {
      await saveChannel(ctx, c.id, { name: c.name, kind: c.kind, enabled: false })
    }
  } else if (key === 'ai') {
    ctx.require('ai.manage')
    const settings = await aiSettings(ctx)
    if (settings.provider && settings.keySource === 'own') await saveOwnKey(ctx, settings.provider, null)
    await saveAiSettings(ctx, { ...settings, provider: null })
  } else throw invalid('nothing_to_disconnect', 'Nothing is connected here')
  await ctx.tx
    .deleteFrom('setup.connectionCheck')
    .where('branchId', '=', ctx.branch)
    .where('key', '=', key)
    .execute()
  await ctx.audit('setup.disconnected', { details: { key } })
  await ctx.live('setup')
}
