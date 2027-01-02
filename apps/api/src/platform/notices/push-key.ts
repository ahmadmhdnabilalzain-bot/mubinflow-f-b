import { seal, unseal } from '../crypto.ts'
import { withSystem } from '../db.ts'
import type { Services } from '../services.ts'
import { generateVapidKeys, type VapidKeys } from './webpush.ts'

const cache = new WeakMap<Services, Promise<VapidKeys>>()
const NAME = 'vapid'

async function load(services: Services): Promise<VapidKeys> {
  const read = () =>
    withSystem(services.side, (tx) =>
      tx.selectFrom('platform.serverKey').selectAll().where('name', '=', NAME).executeTakeFirst(),
    )
  let row = await read()
  if (!row) {
    const made = generateVapidKeys()
    await withSystem(services.side, (tx) =>
      tx
        .insertInto('platform.serverKey')
        .values({
          name: NAME,
          publicKey: made.publicKey,
          // Never leaves this server, so this server's own key protects it.
          sealedPrivateKey: seal(made.privateKey, services.config.secretKey, NAME),
        })
        .onConflict((c) => c.column('name').doNothing())
        .execute(),
    )
    row = await read()
  }
  if (!row) throw new Error('The push key could not be stored')
  return {
    publicKey: row.publicKey,
    privateKey: unseal(row.sealedPrivateKey, services.config.secretKey, NAME),
  }
}

/** This server's key pair, made the first time it is needed. */
export function serverKeys(services: Services): Promise<VapidKeys> {
  const known = cache.get(services)
  if (known) return known
  const loading = load(services).catch((error) => {
    cache.delete(services)
    throw error
  })
  cache.set(services, loading)
  return loading
}
