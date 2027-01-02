/** Which ports a new installation uses. A venue's computer may already run something else, often on port 80. */
import { createServer } from 'node:net'
import type { Settings } from './settings.ts'

type Port = 'httpPort' | 'httpsPort' | 'databasePort' | 'appPort'

/** The usual one first, then ones people can still type. */
const CANDIDATES: Record<Port, readonly number[]> = {
  httpPort: [80, 8080, 8088, 8090, 8880],
  httpsPort: [443, 8443, 9443, 10443],
  databasePort: [5433, 5434, 5435, 5436],
  appPort: [4000, 4010, 4020, 4030],
}

/** Tried the way it is used later: on every address. Taken or refused by the system is the same to us. */
export const isFree = (port: number) =>
  new Promise<boolean>((resolve) => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.listen({ port, host: '0.0.0.0', exclusive: true }, () => server.close(() => resolve(true)))
  })

export async function firstFree(
  candidates: readonly number[],
  free: (port: number) => Promise<boolean> = isFree,
): Promise<number> {
  for (const port of candidates) if (await free(port)) return port
  throw new Error(`Another program uses the ports ${candidates.join(', ')}. Close it and install again.`)
}

/** Ports for a new installation. One that was named is taken as it is. */
export async function choosePorts(
  given: Partial<Settings>,
  free?: (port: number) => Promise<boolean>,
): Promise<Pick<Settings, Port>> {
  const pick = async (name: Port) => given[name] ?? (await firstFree(CANDIDATES[name], free))
  return {
    httpPort: await pick('httpPort'),
    httpsPort: await pick('httpsPort'),
    databasePort: await pick('databasePort'),
    appPort: await pick('appPort'),
  }
}
