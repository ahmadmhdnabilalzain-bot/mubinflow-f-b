import { dealroomApi } from '@mubinflow/contracts'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Implement } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import {
  addDocument,
  createFolder,
  createLink,
  endLink,
  listFolders,
  removeDocument,
  seal,
} from '../application/folders.ts'
import { readDocument, readFolder } from '../application/reading.ts'

export function dealroomRoutes(implement: Implement): void {
  implement(dealroomApi.folders, (ctx) => listFolders(ctx))
  implement(dealroomApi.createFolder, (ctx, { body }) => createFolder(ctx, body))
  implement(dealroomApi.addDocument, (ctx, { params, body }) => addDocument(ctx, params.id, body))
  implement(dealroomApi.removeDocument, (ctx, { params }) => removeDocument(ctx, params.id))
  implement(dealroomApi.seal, (ctx, { params }) => seal(ctx, params.id))
  implement(dealroomApi.createLink, (ctx, { params, body }) => createLink(ctx, params.id, body))
  implement(dealroomApi.endLink, (ctx, { params }) => endLink(ctx, params.id))
  implement.public(dealroomApi.view, (ctx, { params }) => readFolder(ctx.services, params.token))
}

const FileAddress = z.object({ token: z.string().min(20).max(100), id: z.uuid() })

/** A document is a download, which the contracts cannot describe. */
export function dealroomFiles(api: FastifyInstance, services: Services): void {
  const config = { rateLimit: { max: 200, timeWindow: 10 * 60_000 } }
  api.get('/public/dealroom/:token/documents/:id', { config }, async (request, reply) => {
    const { token, id } = FileAddress.parse(request.params)
    const file = await readDocument(services, token, id)
    return reply
      .type(file.mime)
      .header('content-security-policy', "default-src 'none'; sandbox")
      .header('cache-control', 'no-store')
      .header('x-content-type-options', 'nosniff')
      .header(
        'content-disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(file.name ?? file.title)}`,
      )
      .send(file.data)
  })
}
