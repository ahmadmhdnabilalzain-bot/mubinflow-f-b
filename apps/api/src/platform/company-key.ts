import { createHmac, randomBytes } from 'node:crypto'
import { newId } from '@mubinflow/core'
import { seal, unseal } from './crypto.ts'
import type { Tx } from './db.ts'
import { followsCloud } from './responsibility.ts'
import type { Services } from './services.ts'

async function load(tx: Tx, services: Services, companyId: string): Promise<Buffer | null> {
  const row = await tx
    .selectFrom('platform.companyKey')
    .select('sealed')
    .where('companyId', '=', companyId)
    .executeTakeFirst()
  return row ? Buffer.from(unseal(row.sealed, services.config.secretKey, companyId), 'base64url') : null
}

export async function storeCompanyKey(
  tx: Tx,
  services: Services,
  companyId: string,
  key: Buffer,
): Promise<void> {
  const sealed = seal(key.toString('base64url'), services.config.secretKey, companyId)
  await tx
    .insertInto('platform.companyKey')
    .values({ id: newId(services.clock.now().getTime()), companyId, sealed })
    .onConflict((c) => c.column('companyId').doNothing())
    .execute()
}

/**
 * The company's own key. Made on first use, except on a venue server connected to a cloud: that one received it when it
 * was connected, before anything else of the company, so it is always there.
 */
export async function companyKey(tx: Tx, services: Services, companyId: string): Promise<Buffer> {
  const known = await load(tx, services, companyId)
  if (known) return known
  if (await followsCloud(services, tx)) throw new Error('This server did not receive the key of the company')
  await storeCompanyKey(tx, services, companyId, randomBytes(32))
  // Somebody else may have been faster. What is stored counts.
  const stored = await load(tx, services, companyId)
  if (!stored) throw new Error('The key of the company could not be stored')
  return stored
}

/** A fingerprint that can be looked up but not guessed back, for codes such as those on gift cards. */
export const keyedHash = (text: string, key: Buffer): string =>
  createHmac('sha256', key).update(text).digest('hex')
