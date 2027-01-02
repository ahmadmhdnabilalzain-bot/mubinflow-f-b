import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { invalid } from '../../../platform/errors.ts'
import { MAX_UPLOAD_BYTES } from '../../../platform/files.ts'
import type { Services } from '../../../platform/services.ts'
import { portalFile } from '../application/portal.ts'

const Fields = z.object({
  kind: z.enum(['delivery_note', 'bill']),
  orderId: z.uuid().nullable(),
  reference: z.string().trim().max(120).nullable(),
  note: z.string().trim().max(500).nullable(),
})

/** A supplier sends a file from their page: one request with the file and what it is. */
export function supplierPortalRoutes(app: FastifyInstance, services: Services): void {
  app.post(
    '/purchasing/public/portal/:token/file',
    { bodyLimit: MAX_UPLOAD_BYTES + 100_000, config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } },
    async (request) => {
      const { token } = z.object({ token: z.string().max(200) }).parse(request.params)
      const part = await request.file({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } })
      if (!part) throw invalid('file_missing', 'No file was sent')
      const text = (name: string) => {
        const field = part.fields[name]
        return field && 'value' in field && String(field.value) ? String(field.value) : null
      }
      const fields = Fields.safeParse({
        kind: text('kind'),
        orderId: text('orderId'),
        reference: text('reference'),
        note: text('note'),
      })
      if (!fields.success) throw invalid('invalid_input', 'Some fields need attention')
      return portalFile(services, token, {
        ...fields.data,
        file: { data: await part.toBuffer(), mime: part.mimetype, name: part.filename },
      })
    },
  )
}
