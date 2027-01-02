/**
 * Runs the server on a computer in the venue: database, app, front door, the nightly backup, new versions and the
 * certificate. The computer starts this one program when it starts.
 */

import { AppProcess, migrate, openShifts } from './app.ts'
import { backupNow, nightly, restore } from './backup.ts'
import { type CertificateSetup, ensureCertificate, setupFor } from './certificates.ts'
import { createCluster, startCluster, stopCluster } from './database.ts'
import { type Front, openFront } from './front.ts'
import { folders, type Settings } from './settings.ts'
import { readStatus } from './status.ts'
import { currentRelease, type Outcome, type UpdateSteps, update, waitingRelease } from './update.ts'

const DAY = 86_400_000

const clock = (at: Date) =>
  `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`

/** The night's backup is due at its time, and at once when the computer was off then. */
export function backupDue(s: Settings, lastSuccess: Date | null, at: Date): boolean {
  if (!lastSuccess || at.getTime() - lastSuccess.getTime() > DAY) return true
  const [hours = 0, minutes = 0] = s.backupAt.split(':').map(Number)
  const today = new Date(at)
  today.setHours(hours, minutes, 0, 0)
  return clock(at) >= s.backupAt && lastSuccess < today
}

const lastBackup = (s: Settings) => {
  const done = readStatus(folders(s.home).status)
    .filter((l) => l.kind === 'backup' && l.ok)
    .at(-1)
  return done ? new Date(done.at) : null
}

export interface Supervisor {
  /** One look at what is due. Returns what happened with a waiting version. */
  tick(at?: Date): Promise<Outcome>
  front: Front
  app: AppProcess
  stop(): Promise<void>
}

export async function startSupervisor(
  s: Settings,
  options: { certificate?: CertificateSetup | null; onUpdated?: () => void } = {},
): Promise<Supervisor> {
  if (s.managedDatabase) {
    await createCluster(s)
    await startCluster(s)
  }
  const release = currentRelease(s)
  if (!release) throw new Error('No version is installed. Run "setup" first.')
  const app = new AppProcess(s)
  const front = await openFront({ target: s.appPort, httpPort: s.httpPort, httpsPort: s.httpsPort })
  await migrate(s, release)
  app.start(release)

  const certificateSetup = options.certificate === undefined ? setupFor(s) : options.certificate
  let certificateChecked = 0
  const secure = async (at: Date) => {
    certificateChecked = at.getTime()
    const certificate = await ensureCertificate(s, certificateSetup, at)
    if (certificate) await front.secure(certificate)
  }

  const steps: UpdateSteps = {
    openShifts: (of) => openShifts(s, of),
    backup: () => backupNow(s),
    stop: () => app.stop(),
    migrate: (of) => migrate(s, of),
    async start(of) {
      app.start(of)
      return app.healthy()
    },
    async restore(name) {
      await restore(s, name)
    },
  }

  let busy: Promise<Outcome> | null = null
  const look = async (at: Date): Promise<Outcome> => {
    let outcome: Outcome = 'nothing'
    if (backupDue(s, lastBackup(s), at)) await nightly(s, at)
    if (waitingRelease(s)) outcome = await update(s, steps, { at })
    // Once a day is plenty, and it also tells the DNS if the router gave the computer another address.
    if (at.getTime() - certificateChecked > DAY) await secure(at)
    return outcome
  }
  return {
    app,
    front,
    tick(at = new Date()) {
      // A long round is not overtaken by the next.
      busy ??= look(at)
        .then((outcome) => {
          if (outcome === 'installed') options.onUpdated?.()
          return outcome
        })
        .finally(() => {
          busy = null
        })
      return busy
    },
    async stop() {
      await busy?.catch(() => undefined)
      await app.stop()
      await front.close()
      if (s.managedDatabase) await stopCluster(s)
    },
  }
}
