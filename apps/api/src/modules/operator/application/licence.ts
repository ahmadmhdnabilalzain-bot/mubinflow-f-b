import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import {
  type AddonCode,
  featuresOf,
  type LicenceFile,
  PLAN_FEATURES,
  type PlanCode,
  type PlanFeature,
} from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { seal, unseal } from '../../../platform/crypto.ts'
import { type Tx, withSystem } from '../../../platform/db.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import type { Services } from '../../../platform/services.ts'
import { standingOn } from '../domain/account.ts'
import { LICENCE, type LicenceBody, withLicenceAge } from '../domain/licence.ts'
import { type Account, COMPANY_CLOSING_HOUR, licensable } from './account.ts'

const SEALED_FOR = 'operator.signing_key'
const spki = (publicKey: string) =>
  createPublicKey({ key: Buffer.from(publicKey, 'base64url'), format: 'der', type: 'spki' })

interface SigningKey {
  privateKey: ReturnType<typeof createPrivateKey>
  publicKey: string
}

/** The seller's key, made the first time it is needed. */
export async function signingKey(services: Services): Promise<SigningKey> {
  const load = () =>
    withSystem(services.side, (tx) => tx.selectFrom('operator.signingKey').selectAll().executeTakeFirst())
  let row = await load()
  if (!row) {
    const pair = generateKeyPairSync('ed25519')
    const privateKey = pair.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url')
    await withSystem(services.side, (tx) =>
      tx
        .insertInto('operator.signingKey')
        .values({
          privateSealed: seal(privateKey, services.config.secretKey, SEALED_FOR),
          publicKey: pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'),
        })
        // Somebody else may have been faster. What is stored counts.
        .onConflict((c) => c.doNothing())
        .execute(),
    )
    row = await load()
  }
  if (!row) throw new Error('The signing key could not be stored')
  const der = Buffer.from(unseal(row.privateSealed, services.config.secretKey, SEALED_FOR), 'base64url')
  return {
    privateKey: createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }),
    publicKey: row.publicKey,
  }
}

async function write(services: Services, body: LicenceBody): Promise<LicenceFile> {
  const key = await signingKey(services)
  const text = JSON.stringify(body)
  return {
    body: text,
    signature: sign(null, Buffer.from(text), key.privateKey).toString('base64url'),
    publicKey: key.publicKey,
  }
}

/** The key this server believes: the one built in, or the one of the first licence it accepted. */
async function knownKey(services: Services): Promise<string | null> {
  if (services.config.licencePublicKey) return services.config.licencePublicKey
  const row = await withSystem(services.side, (tx) =>
    tx.selectFrom('operator.trustedKey').select('publicKey').executeTakeFirst(),
  )
  return row?.publicKey ?? null
}

const signedBy = (publicKey: string, file: LicenceFile): boolean =>
  verify(null, Buffer.from(file.body), spki(publicKey), Buffer.from(file.signature, 'base64url'))

/**
 * What a licence says, or null when it does not hold. meet: a licence that came from the cloud may introduce the key.
 * One loaded by hand may not, or anybody could write their own.
 */
async function read(services: Services, file: LicenceFile, meet = false): Promise<LicenceBody | null> {
  try {
    const known = await knownKey(services)
    if (!known && !meet) return null
    if (!signedBy(known ?? file.publicKey, file)) return null
    if (!known) {
      await withSystem(services.side, (tx) =>
        tx
          .insertInto('operator.trustedKey')
          .values({ publicKey: file.publicKey })
          .onConflict((c) => c.doNothing())
          .execute(),
      )
    }
    return JSON.parse(file.body) as LicenceBody
  } catch {
    return null
  }
}

const ownLicence = (tx: Tx) =>
  tx
    .selectFrom('operator.licence')
    .select(['id', 'branchId', 'body', 'signature', 'publicKey'])
    .executeTakeFirst()

/**
 * Where the account stands according to the licence on this server. A server without one is never limited. One that also
 * has no cloud to send it one says so.
 */
export async function licensed(
  tx: Tx,
  services: Services,
  now: Date,
  closingHour: number,
): Promise<Account | null> {
  const row = await ownLicence(tx)
  if (!row) {
    if (services.config.cloudUrl || (await followsCloud(services, tx))) return null
    const warnings = [{ code: 'no_licence' as const, on: businessDay(now, closingHour) }]
    return { level: 'full', reason: 'ok', warnings, features: [...PLAN_FEATURES] }
  }
  const body = await read(services, row, true)
  if (!body) {
    // Only the office waits: food safety and the rest of service must not depend on a file being intact.
    return { level: 'limited', reason: 'licence_old', warnings: [], features: [...PLAN_FEATURES] }
  }
  // A clock set back does not make a licence young again.
  const today = [
    businessDay(now, closingHour),
    businessDay(new Date(body.issuedAt), closingHour),
  ].sort()[1] as string
  const standing = body.facts
    ? standingOn(body.facts, today)
    : { level: 'full' as const, reason: 'ok' as const, warnings: [] }
  return { ...withLicenceAge(standing, body.validUntil, today), features: body.features as PlanFeature[] }
}

const branchesWithServer = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('platform.syncPeer')
    .select('branchId')
    .where('kind', '=', 'venue')
    .where('revokedAt', 'is', null)
    .where('branchId', 'is not', null)
    .execute()

/**
 * Writes a fresh licence for every branch of this company with its own server. Called after each change of the account
 * and by the hourly job; an unchanged one is renewed once a day.
 */
export async function refreshLicences(ctx: Ctx): Promise<void> {
  if (ctx.services.config.nodeKind !== 'cloud') return
  const branches = await branchesWithServer(ctx)
  if (branches.length === 0) return
  const known = await licensable(ctx.tx)
  const today = businessDay(ctx.now, COMPANY_CLOSING_HOUR)
  for (const { branchId } of branches) {
    if (!branchId) continue
    const body: LicenceBody = {
      companyId: ctx.companyId,
      branchId,
      issuedAt: ctx.now.toISOString(),
      validUntil: addDays(today, LICENCE.days),
      facts: known?.facts ?? null,
      features: known?.features ?? [...PLAN_FEATURES],
    }
    const before = await ctx.tx
      .selectFrom('operator.licence')
      .select('body')
      .where('branchId', '=', branchId)
      .executeTakeFirst()
    if (!known && !before) continue
    if (before) {
      const old = JSON.parse(before.body) as LicenceBody
      const same = JSON.stringify([old.facts, old.features, old.validUntil])
      if (same === JSON.stringify([body.facts, body.features, body.validUntil])) continue
    }
    await save(ctx.tx, ctx.companyId, branchId, await write(ctx.services, body))
  }
}

async function save(tx: Tx, companyId: string, branchId: string, file: LicenceFile): Promise<void> {
  await tx
    .insertInto('operator.licence')
    .values({
      id: sql<string>`platform.stable_id('licence', ${companyId}::text, ${branchId}::text)`,
      companyId,
      branchId,
      ...file,
    })
    .onConflict((c) => c.columns(['companyId', 'branchId']).doUpdateSet(file))
    .execute()
}

export async function licenceState(ctx: Ctx) {
  const row = await ctx.tx
    .selectFrom('operator.licence')
    .select('body')
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  return {
    installationId: ctx.companyId,
    onOwnServer: ctx.services.config.nodeKind === 'venue',
    validUntil: row ? (JSON.parse(row.body) as LicenceBody).validUntil : null,
  }
}

/** A licence file from the seller, for a server that has no connection to the cloud. */
export async function importLicence(ctx: Ctx, file: LicenceFile) {
  const body = await read(ctx.services, file)
  if (!body || body.companyId !== ctx.companyId || body.branchId !== ctx.branch) {
    throw invalid('licence_invalid', 'This licence file was not written for this server, or was changed')
  }
  const row = await ctx.tx
    .selectFrom('operator.licence')
    .select('body')
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (row && (JSON.parse(row.body) as LicenceBody).issuedAt > body.issuedAt) {
    throw conflict('licence_older', 'A newer licence is already loaded')
  }
  await save(ctx.tx, ctx.companyId, ctx.branch, file)
  await ctx.audit('operator.licence_loaded', { details: { validUntil: body.validUntil } })
  await ctx.live('operator', { branchId: null })
  return { ok: true as const }
}

/** A licence for an installation the cloud does not know, such as a server sold to run on its own. */
export function issueOffline(
  services: Services,
  input: {
    installationId: string
    branchId: string
    plan: PlanCode
    addons: AddonCode[]
    validUntil: string
  },
): Promise<LicenceFile> {
  return write(services, {
    companyId: input.installationId,
    branchId: input.branchId,
    issuedAt: services.clock.now().toISOString(),
    validUntil: input.validUntil,
    facts: null,
    features: featuresOf(input.plan, input.addons),
  })
}
