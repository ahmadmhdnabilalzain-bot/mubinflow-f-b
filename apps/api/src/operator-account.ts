import { buildApp } from './app.ts'
import { createFirstOwner } from './modules/operator/index.ts'
import type { Config } from './platform/config.ts'
import { newToken } from './platform/crypto.ts'

/** Makes an owner of the seller's console, and returns a first password to hand over. */
export async function createOperatorOwner(config: Config, email: string, name: string): Promise<string> {
  const app = await buildApp({ ...config, logLevel: 'silent' })
  try {
    const password = newToken().slice(0, 20)
    await createFirstOwner(app.services, { email, name, password })
    return password
  } finally {
    await app.close()
  }
}
