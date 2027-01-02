import { isIPv4 } from 'node:net'
import type { BodyOf, syncApi } from '@mubinflow/contracts'
import { withSystem } from '../../../platform/db.ts'
import { AppError, conflict, invalid } from '../../../platform/errors.ts'
import type { Services } from '../../../platform/services.ts'
import type { CloudLine } from '../infrastructure/cloud-line.ts'

const PRIVATE = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/
/** Inside the building, where certificates are rare. The name must be an address: anyone can register 10.example.com. */
const isLocal = (host: string) => host === 'localhost' || (isIPv4(host) && PRIVATE.test(host))

/** Connects a fresh venue server. Only possible while it holds no company, so it cannot be taken over later. */
export async function linkToCloud(
  services: Services,
  line: CloudLine | undefined,
  input: BodyOf<typeof syncApi.linkToCloud>,
) {
  if (!line) throw new AppError(404, 'not_a_venue_server', 'This is not a venue server')
  const url = new URL(input.cloudUrl)
  if (url.protocol !== 'https:' && !isLocal(url.hostname)) {
    throw invalid('https_needed', 'The address must start with https')
  }
  const existing = await withSystem(services.db, (tx) =>
    tx.selectFrom('identity.company').select('id').limit(1).executeTakeFirst(),
  )
  // A server the cloud no longer knows may be connected again, with everything it holds.
  const again = (await line.about()).forgotten
  if (!again && (existing || line.state !== 'unlinked'))
    throw conflict('already_in_use', 'This server is already in use')
  return line.pair(url.origin, input.code)
}
