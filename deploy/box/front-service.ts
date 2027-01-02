/**
 * The front door of a venue server that runs in Docker (compose service "https-venue"): gets and renews the certificate
 * and passes requests on to the app.
 */
import { ensureCertificate, setupFor } from './certificates.ts'
import { openFront } from './front.ts'
import { defaults, type Settings } from './settings.ts'

const env = process.env
const provider =
  env.MF_HTTPS_PROVIDER || (env.MF_HTTPS_NAME?.endsWith('.duckdns.org') ? 'duckdns' : 'cloudflare')
const settings: Settings = {
  ...defaults('/state'),
  httpsName: env.MF_HTTPS_NAME ?? '',
  httpsProvider: provider as Settings['httpsProvider'],
  httpsToken: env.MF_HTTPS_TOKEN ?? '',
}

const front = await openFront({ target: 4000, targetHost: 'app', httpPort: 8080, httpsPort: 8443 })

async function secure() {
  // Inside a container the computer's address in the venue cannot be seen, so install.sh writes it down.
  const setup = setupFor(settings)
  const certificate = await ensureCertificate(
    settings,
    setup && { ...setup, address: () => env.MF_LAN_ADDRESS || null },
  )
  if (certificate) await front.secure(certificate)
}

const round = () => secure().catch((error) => process.stderr.write(`${(error as Error).stack}\n`))
await round()
setInterval(round, 86_400_000)
process.once('SIGTERM', () => void front.close().then(() => process.exit(0)))
