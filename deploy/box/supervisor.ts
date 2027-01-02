/**
 * Runs the server on a computer in the venue: database, app, front door, the nightly backup, new versions and the
 * certificate. The computer starts this one program when it starts.
 */

import path from 'node:path'
import { AppProcess, migrate, openShifts } from './app.ts'
import { backupNow, nightly } from './backup.ts'
import { OwnBridge } from './bridge.ts'
import { type CertificateSetup, ensureCertificate, setupFor, useCloudCertificate } from './certificates.ts'
import { createCluster, replaceDatabase, startCluster, stopCluster } from './database.ts'
import { diskEncrypted } from './disk.ts'
import { fetchNewer } from './download.ts'
import { type Front, openFront } from './front.ts'
import { linkPackages } from './release.ts'
import { folders, type Settings } from './settings.ts'
import { readStatus, writeStatus } from './status.ts'
import {
  currentRelease,
  inWindow,
  type Outcome,
  stage,
  type UpdateSteps,
  update,
  versionOf,
  waitingRelease,
} from './update.ts'
import { pruneVersions } from './versions.ts'

const DAY = 86_400_000
const HOUR = 3_600_000

const clock = (at: Date) =>
  `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`

/**
 * The night's backup is due at its time, and at once when the computer was off then. After a failure the next try is
 * an hour later, not the next minute.
 */
export function backupDue(
  s: Settings,
  lastSuccess: Date | null,
  at: Date,
  lastFailure: Date | null = null,
): boolean {
  if (lastFailure && at.getTime() - lastFailure.getTime() < HOUR) return false
  if (!lastSuccess || at.getTime() - lastSuccess.getTime() > DAY) return true
  const [hours = 0, minutes = 0] = s.backupAt.split(':').map(Number)
  const today = new Date(at)
  today.setHours(hours, minutes, 0, 0)
  return clock(at) >= s.backupAt && lastSuccess < today
}

const lastBackup = (s: Settings) => {
  const all = readStatus(folders(s.home).status).filter((l) => l.kind === 'backup')
  const done = all.filter((l) => l.ok).at(-1)
  const latest = all.at(-1)
  return {
    success: done ? new Date(done.at) : null,
    failure: latest && !latest.ok ? new Date(latest.at) : null,
  }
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
  // The app inherits it, and its health page warns where the drive is not protected.
  process.env.MF_DISK_ENCRYPTED ||= await diskEncrypted(s.home)
  const app = new AppProcess(s)
  const bridge = new OwnBridge(s)
  const front = await openFront({ target: s.appPort, httpPort: s.httpPort, httpsPort: s.httpsPort })
  await migrate(s, release)
  app.start(release)

  const certificateSetup = options.certificate === undefined ? setupFor(s) : options.certificate
  let certificateChecked = 0
  let fromCloud = { cert: '', noted: 0 }
  const secure = async (at: Date) => {
    certificateChecked = at.getTime()
    const certificate = await ensureCertificate(s, certificateSetup, at)
    if (certificate) await front.secure(certificate)
    // Without one, for example because the internet is not there yet, the next try is in an hour.
    else certificateChecked = at.getTime() - DAY + HOUR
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
    // Not the owner's "restore", which refuses on a server that follows a cloud: this goes back a few minutes.
    async restore(name) {
      await replaceDatabase(s, path.join(folders(s.home).backups, name))
    },
  }

  let asked = 0
  /** Off unless set up. Asks once a night, in the window, and only stages: the usual rules put it in. */
  const fetchUpdate = async (at: Date) => {
    if (!s.updateUrl || !s.updateKey || waitingRelease(s) || !inWindow(s, at)) return
    if (at.getTime() - asked < 12 * HOUR) return
    asked = at.getTime()
    const release = await fetchNewer({
      address: s.updateUrl,
      publicKey: s.updateKey,
      have: versionOf(currentRelease(s)),
      directory: folders(s.home).versions,
    })
    // One that was taken back is still on the disk, and fetchNewer leaves it alone.
    if (release) {
      linkPackages(release)
      stage(s, release)
    }
  }

  let busy: Promise<Outcome> | null = null
  const look = async (at: Date): Promise<Outcome> => {
    let outcome: Outcome = 'nothing'
    const { success, failure } = lastBackup(s)
    // A failed backup is written down and shown. It must not keep the certificate or the night from going on.
    if (backupDue(s, success, at, failure)) {
      await nightly(s, at).catch((error) =>
        process.stderr.write(`Backup failed: ${(error as Error).message}\n`),
      )
    }
    await bridge
      .keep(currentRelease(s))
      .catch((error) => process.stderr.write(`No bridge yet: ${(error as Error).message}\n`))
    await fetchUpdate(at).catch((error) => {
      writeStatus(folders(s.home).status, 'update', false, `not_fetched:${(error as Error).message}`)
    })
    if (waitingRelease(s)) outcome = await update(s, steps, { at })
    if (outcome === 'installed') pruneVersions(s, folders(s.home).versions)
    // Without a name of its own, the certificate the app got from the cloud is used, as soon as it is there.
    if (!certificateSetup) {
      const directory = folders(s.home).certificates
      const take = front.secure.bind(front)
      fromCloud = await useCloudCertificate(directory, folders(s.home).status, take, fromCloud, at)
    }
    // Once a day is plenty, and it also tells the DNS if the router gave the computer another address.
    else if (at.getTime() - certificateChecked > DAY) await secure(at)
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
      await bridge.stop()
      await app.stop()
      await front.close()
      if (s.managedDatabase) await stopCluster(s)
    },
  }
}
