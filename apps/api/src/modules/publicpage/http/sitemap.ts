import type { FastifyInstance } from 'fastify'
import type { Services } from '../../../platform/services.ts'
import { searchSitemap, siteOf } from '../application/search.ts'
import { robots } from '../domain/sitemap.ts'

const LIMIT = { config: { rateLimit: { max: 60, timeWindow: 60_000 } } }

export function sitemapRoutes(app: FastifyInstance, services: Services): void {
  app.get('/sitemap.xml', LIMIT, async (request, reply) =>
    reply
      .type('application/xml; charset=utf-8')
      .header('cache-control', 'public, max-age=3600')
      .send(await searchSitemap(services, request.hostname)),
  )
  app.get('/robots.txt', LIMIT, async (request, reply) =>
    reply
      .type('text/plain; charset=utf-8')
      .header('cache-control', 'public, max-age=3600')
      .send(robots(await siteOf(services, request.hostname))),
  )
}
