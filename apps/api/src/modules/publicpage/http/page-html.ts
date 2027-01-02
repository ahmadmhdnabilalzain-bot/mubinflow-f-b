import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import type { Services } from '../../../platform/services.ts'
import { previewPage } from '../application/preview.ts'

const LIMIT = { config: { rateLimit: { max: 600, timeWindow: 300_000 } } }

/** Serves a public page with its own head, for link previews and search engines. The app then draws it. */
export function pageHtmlRoutes(app: FastifyInstance, services: Services): void {
  const { webDir } = services.config
  const file = webDir ? path.join(webDir, 'index.html') : null
  if (!file || !existsSync(file)) return
  const template = readFileSync(file, 'utf8')
  app.get<{ Params: { slug: string }; Querystring: { lang?: string } }>(
    '/v/:slug',
    LIMIT,
    async (request, reply) => {
      const lang = request.query.lang === 'ar' ? 'ar' : 'en'
      const html = await previewPage(services, request.params.slug, lang, template)
      // No such page: the app says so.
      if (!html) return reply.callNotFound()
      return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(html)
    },
  )
}
