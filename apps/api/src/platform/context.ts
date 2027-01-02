import { EVENTS, type EventName, type EventPayload, type Permission } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import { type Actor, can, heldEverywhere } from './actor.ts'
import { companyKey, keyedHash } from './company-key.ts'
import { seal, unseal } from './crypto.ts'
import { json, type Tx } from './db.ts'
import { allBranchesNeeded, forbidden, invalid } from './errors.ts'
import { once } from './remember.ts'
import type { Services } from './services.ts'
import { REVERSIBLE } from './setting-history.ts'

export interface LiveMessage {
  topic: string
  branchId: string | null
  /** The record that changed, when one did. */
  id?: string | undefined
  /** Guests only receive messages addressed to their own session subject. */
  guestId?: string | undefined
  /** The server this message came from, so it is not sent back there. */
  via?: string | undefined
}

export interface NotificationInput {
  kind: string
  severity?: 'info' | 'warning' | 'critical'
  params?: Record<string, unknown>
  link?: string
  /** One of the two: a person, or everyone holding a permission. */
  userId?: string
  permission?: Permission
  branchId?: string | null
  /** The same key is only ever sent once. */
  dedupeKey?: string
  /**
   * More to say in an email, beyond the few words that may show on a locked screen. Never a guest's name, an allergy or
   * anything else private.
   */
  away?: { en: string; ar: string }
  /** A stored file that an email about this carries with it. */
  fileId?: string
}

/**
 * Everything a use case needs for one piece of work: a transaction limited to one company, who is asking,
 * the time, and ways to announce what happened. Use cases take it as their first argument.
 */
export class Ctx {
  readonly tx: Tx
  readonly companyId: string
  readonly branchId: string | null
  readonly actor: Actor
  readonly now: Date
  readonly services: Services
  /** The right the screen asked for, when this work is one person's request. */
  readonly right: Permission | null
  #approvedBy: string | null
  readonly #redeem: ((permission: Permission) => Promise<string | null>) | null

  constructor(init: {
    tx: Tx
    companyId: string
    branchId: string | null
    actor: Actor
    now: Date
    services: Services
    approvedBy?: string | null
    /** Uses up a manager's approval sent with the request. Only on endpoints that allow approval. */
    redeem?: ((permission: Permission) => Promise<string | null>) | null
    right?: Permission | null
  }) {
    this.right = init.right ?? null
    this.tx = init.tx
    this.companyId = init.companyId
    this.branchId = init.branchId
    this.actor = init.actor
    this.now = init.now
    this.services = init.services
    this.#approvedBy = init.approvedBy ?? null
    this.#redeem = init.redeem ?? null
  }

  /** The manager whose PIN allowed this, if one was needed. */
  get approvedBy(): string | null {
    return this.#approvedBy
  }

  /**
   * For permissions that depend on what is being done, such as the size of a discount: passes when the person
   * holds it, or when a manager who does has approved with their PIN. Refuses otherwise.
   */
  async allow(permission: Permission): Promise<void> {
    if (this.can(permission)) return
    const approver = await this.#redeem?.(permission)
    if (!approver) throw forbidden(permission)
    this.#approvedBy = approver
  }

  /** The branch being worked in. Only endpoints with scope 'branch' have one. */
  get branch(): string {
    if (!this.branchId) throw invalid('branch_required', 'Choose a branch first')
    return this.branchId
  }

  /** The same work and transaction, in one branch. For work that starts from the whole company. */
  inBranch(branchId: string): Ctx {
    return new Ctx({ ...this, branchId })
  }

  newId(): string {
    return newId(this.now.getTime())
  }

  can(permission: Permission): boolean {
    return can(this.actor, permission, this.branchId)
  }

  require(permission: Permission): void {
    if (!this.can(permission)) throw forbidden(permission)
  }

  /** For work on what all branches share, when only some of what an endpoint does is that. */
  async requireEverywhere(permission: Permission): Promise<void> {
    this.require(permission)
    if (!(await heldEverywhere(this.tx, this.actor, permission))) throw allBranchesNeeded(permission)
  }

  /** Encrypts what nobody should read in the database, such as allergies or bank details. */
  async seal(plain: string): Promise<string> {
    return seal(plain, await companyKey(this.tx, this.services, this.companyId), this.companyId)
  }

  /** Reads what was encrypted with seal(), on any server of the company. */
  async unseal(sealed: readonly string[]): Promise<string[]> {
    if (sealed.length === 0) return []
    const key = await companyKey(this.tx, this.services, this.companyId)
    return sealed.map((text) => unseal(text, key, this.companyId))
  }

  /** For secrets that are only ever compared, such as gift card codes. The same on every server of the company. */
  async keyedHash(text: string): Promise<string> {
    return keyedHash(text, await companyKey(this.tx, this.services, this.companyId))
  }

  /** Announces something that happened. Handlers in other modules run after this transaction commits. */
  async emit<N extends EventName>(name: N, payload: EventPayload<N>): Promise<void> {
    const schema: z.ZodType = EVENTS[name]
    const id = this.newId()
    await this.tx
      .insertInto('platform.event')
      .values({
        id,
        companyId: this.companyId,
        branchId: this.branchId,
        type: name,
        payload: json(schema.parse(payload)),
        occurredAt: this.now.toISOString(),
      })
      .execute()
    const handlers = this.services.handlersFor(name, 'table' in payload ? payload.table : undefined)
    if (handlers.length === 0) return
    await this.tx
      .insertInto('platform.eventDelivery')
      .values(
        handlers.map((handler) => ({
          companyId: this.companyId,
          eventId: id,
          handler,
          nextAttemptAt: this.now.toISOString(),
        })),
      )
      .execute()
    await sql`select pg_notify('mf_events', '')`.execute(this.tx)
  }

  /** Writes to the activity log. Do this for anything an owner may one day ask about. */
  async audit(
    action: string,
    about: { entity?: string; entityId?: string; details?: Record<string, unknown> } = {},
  ): Promise<void> {
    await this.tx
      .insertInto('platform.audit')
      .values({
        id: this.newId(),
        companyId: this.companyId,
        branchId: this.branchId,
        at: this.now.toISOString(),
        actorKind: this.actor.kind,
        actorId: this.actor.id,
        actorName: this.actor.name,
        approvedBy: this.approvedBy,
        deviceId: this.actor.deviceId,
        action,
        entity: about.entity ?? null,
        entityId: about.entityId ?? null,
        details: json(about.details ?? {}),
      })
      .execute()
  }

  /** Tells open screens that something changed, once this transaction commits. Send ids, never data. */
  async live(
    topic: string,
    about: { id?: string; guestId?: string; branchId?: string | null } = {},
  ): Promise<void> {
    const message: LiveMessage & { companyId: string } = {
      companyId: this.companyId,
      topic,
      branchId: about.branchId === undefined ? this.branchId : about.branchId,
      id: about.id,
      guestId: about.guestId,
    }
    await sql`select pg_notify('mf_live', ${JSON.stringify(message)})`.execute(this.tx)
  }

  /** Sends an alert to a person or to everyone who holds a permission. */
  async notify(input: NotificationInput): Promise<void> {
    const inserted = await this.tx
      .insertInto('platform.notification')
      .values({
        id: this.newId(),
        companyId: this.companyId,
        branchId: input.branchId === undefined ? this.branchId : input.branchId,
        userId: input.userId ?? null,
        permission: input.permission ?? null,
        kind: input.kind,
        severity: input.severity ?? 'info',
        params: json({
          ...input.params,
          ...(input.away ? { awayEn: input.away.en, awayAr: input.away.ar } : {}),
          ...(input.fileId ? { fileId: input.fileId } : {}),
        }),
        link: input.link ?? null,
        dedupeKey: input.dedupeKey ?? null,
      })
      .onConflict((c) => c.columns(['companyId', 'dedupeKey']).doNothing())
      .returning('id')
      .executeTakeFirst()
    if (inserted) {
      await this.live('notifications', { id: inserted.id })
      // Who hears of it on their phone or by mail is worked out afterwards, so that nobody at a till waits for it.
      await this.emit('identity.notification_raised', { notificationId: inserted.id })
    }
  }

  /** Makes other transactions with the same key wait until this one ends. For rules that span several rows. */
  async lock(name: string): Promise<void> {
    await sql`select pg_advisory_xact_lock(hashtextextended(${`${this.companyId}:${name}`}, 0))`.execute(
      this.tx,
    )
  }

  /**
   * The next number in a sequence without gaps, for the current branch. Never for the whole company: the cloud and a
   * venue server that cannot see each other would give out the same one.
   */
  async nextNumber(name: string): Promise<number> {
    const next = () =>
      this.tx
        .updateTable('platform.counter')
        .set({ value: sql`value + 1` })
        .where('companyId', '=', this.companyId)
        .where('branchId', '=', this.branch)
        .where('name', '=', name)
        .returning('value')
        .executeTakeFirst()
    const row = await next()
    if (row) return row.value
    // The very first number, which several tills may ask for at once. "do nothing" names no column on purpose: with a
    // column PostgreSQL forgives a clash on that one only, and the fixed id would clash too.
    await this.tx
      .insertInto('platform.counter')
      .values({
        id: sql<string>`platform.stable_id(${this.companyId}::text, ${this.branch}::text, ${name})`,
        companyId: this.companyId,
        branchId: this.branch,
        name,
        value: 0,
      })
      .onConflict((c) => c.doNothing())
      .execute()
    const first = await next()
    if (!first) throw new Error(`No counter for ${name}`)
    return first.value
  }

  /** Writes down what a person changed, so that it can be taken back for a day. */
  async #remember(key: string, value: unknown, branchId: string | null): Promise<void> {
    if (!this.right || this.actor.kind !== 'user' || !REVERSIBLE[key]) return
    const before = await this.tx
      .selectFrom('platform.setting')
      .select('value')
      .where('key', '=', key)
      .where('branchId', branchId ? '=' : 'is', branchId)
      .executeTakeFirst()
    // The database compares the two, so that the order of a record's keys does not matter.
    await sql`
      insert into platform.setting_change (id, company_id, branch_id, key, before, after, permission, by_user_id, by_name, at)
      select ${this.newId()}, ${this.companyId}, ${branchId}, ${key}, ${before ? json(before.value) : null}::jsonb,
        ${json(value)}::jsonb, ${this.right}, ${this.actor.id}, ${this.actor.name}, ${this.now.toISOString()}
      where ${before ? json(before.value) : null}::jsonb is distinct from ${json(value)}::jsonb`.execute(
      this.tx,
    )
  }

  /** Reads a setting: the branch's own value, then the company's, then the default. */
  async setting<S extends z.ZodType>(key: string, schema: S, fallback: z.output<S>): Promise<z.output<S>> {
    const rows = await once(this.tx, 'platform.setting', `${this.companyId} ${this.branchId} ${key}`, () =>
      this.tx
        .selectFrom('platform.setting')
        .select(['branchId', 'value'])
        .where('key', '=', key)
        .where((eb) =>
          eb.or([eb('branchId', 'is', null), ...(this.branchId ? [eb('branchId', '=', this.branchId)] : [])]),
        )
        .execute(),
    )
    const row = rows.find((r) => r.branchId !== null) ?? rows[0]
    return row ? schema.parse(row.value) : fallback
  }

  async saveSetting(key: string, value: unknown, forBranch: string | null = this.branchId): Promise<void> {
    // Two people saving it for the first time at once would clash on the fixed id.
    await this.lock(`setting:${forBranch}:${key}`)
    await this.#remember(key, value, forBranch)
    await this.tx
      .insertInto('platform.setting')
      .values({
        id: sql<string>`platform.stable_id(${this.companyId}::text, ${forBranch}::text, ${key})`,
        companyId: this.companyId,
        branchId: forBranch,
        key,
        value: json(value),
      })
      .onConflict((c) => c.columns(['companyId', 'branchId', 'key']).doUpdateSet({ value: json(value) }))
      .execute()
  }
}
