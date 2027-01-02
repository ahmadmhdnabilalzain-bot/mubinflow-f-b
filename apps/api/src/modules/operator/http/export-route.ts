import { Readable } from 'node:stream'
import type { FastifyInstance } from 'fastify'
import { can, isSupport } from '../../../platform/actor.ts'
import { forbidden, unauthenticated } from '../../../platform/errors.ts'
import { identify, runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { type Entry, zip } from '../../../platform/zip.ts'
import { exportSheets, README } from '../application/export.ts'

/** The export is a file, which a contract cannot describe. Also open while an account is limited or leaving. */
export function exportRoute(app: FastifyInstance, services: Services): void {
  app.get('/operator/export', async (request, reply) => {
    const who = await identify(services, request)
    if (!who) throw unauthenticated()
    if (isSupport(who.actor) || !can(who.actor, 'operator.manage_subscription')) {
      throw forbidden('operator.manage_subscription')
    }
    const { sheets, files } = await runAs(services, who, exportSheets)
    async function* entries(): AsyncGenerator<Entry> {
      yield { name: 'README.txt', data: Buffer.from(README) }
      for (const sheet of sheets) yield { name: sheet.name, data: Buffer.from(sheet.text) }
      for (const file of files) {
        // A file that only exists on a venue's own server so far is left out, and listed.
        const data = await services.files.read(file.id).catch(() => null)
        yield data
          ? { name: `files/${file.name}`, data }
          : { name: `files/${file.name}.missing`, data: Buffer.alloc(0) }
      }
    }
    const day = services.clock.now().toISOString().slice(0, 10)
    return reply
      .type('application/zip')
      .header('content-disposition', `attachment; filename="mubinflow-export-${day}.zip"`)
      .header('cache-control', 'no-store')
      .send(Readable.from(zip(entries())))
  })
}
