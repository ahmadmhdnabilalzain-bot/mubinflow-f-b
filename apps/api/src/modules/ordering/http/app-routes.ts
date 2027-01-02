/**
 * The manifest and icons of a venue's guest app. Public, like the pages they belong to: they say no more than the shop
 * itself shows.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { notFound } from '../../../platform/errors.ts'
import type { Services } from '../../../platform/services.ts'
import { appIdentity } from '../application/guest/app.ts'
import { ICON_SIZES, manifestOf } from '../domain/guest-app.ts'
import { appIcon } from '../infrastructure/app-icon.ts'

const LIMIT = { config: { rateLimit: { max: 300, timeWindow: 60_000 } } }

export function guestAppRoutes(app: FastifyInstance, services: Services): void {
  const identity = async (request: FastifyRequest) => {
    const found = await appIdentity(services, (request.params as { branchId: string }).branchId)
    if (!found) throw notFound('App')
    return found
  }

  app.get('/guest/app/:branchId/manifest.webmanifest', LIMIT, async (request, reply) => {
    const { branchId } = request.params as { branchId: string }
    const { lang } = request.query as { lang?: string }
    const manifest = manifestOf(await identity(request), branchId, lang === 'ar' ? 'ar' : 'en')
    return reply
      .type('application/manifest+json')
      .header('cache-control', 'public, max-age=3600')
      .send(JSON.stringify(manifest))
  })

  app.get('/guest/app/:branchId/icon-:size.png', LIMIT, async (request, reply) => {
    const size = Number((request.params as { size: string }).size)
    if (!ICON_SIZES.some((s) => s === size)) throw notFound('Icon')
    const { color, logoFileId } = await identity(request)
    // A logo that cannot be read leaves the plain icon, not a broken one.
    const logo = logoFileId ? await services.files.read(logoFileId).catch(() => null) : null
    const png = await appIcon(size, color, logo).catch(() => appIcon(size, color, null))
    return reply.type('image/png').header('cache-control', 'public, max-age=86400').send(png)
  })
}
