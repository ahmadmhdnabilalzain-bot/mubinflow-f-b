import { lookup, resolveTxt } from 'node:dns/promises'
import { callOutside } from '../../../platform/outside.ts'
import type { Services } from '../../../platform/services.ts'

/** What the world says about an address: asked of the name servers and of the address itself. */
export interface DomainProbe {
  text(name: string): Promise<string[]>
  addresses(name: string): Promise<string[]>
  /** Whether a browser would get a valid certificate and our own answer there. */
  secure(host: string): Promise<boolean>
}

const real: DomainProbe = {
  text: (name) =>
    resolveTxt(name)
      .then((records) => records.map((parts) => parts.join('')))
      .catch(() => []),
  addresses: (name) =>
    lookup(name, { all: true })
      .then((found) => found.map((a) => a.address))
      .catch(() => []),
  secure: (host) =>
    callOutside(`https://${host}/api/health`, { timeoutMs: 8_000, maxBytes: 10_000 })
      .then((answer) => answer.status === 200)
      .catch(() => false),
}

const probes = new WeakMap<Services, DomainProbe>()

/** For tests. */
export const setDomainProbe = (services: Services, probe: DomainProbe) => {
  probes.set(services, probe)
}

export const domainProbe = (services: Services): DomainProbe => probes.get(services) ?? real
