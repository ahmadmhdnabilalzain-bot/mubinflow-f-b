import { libraryApi as api } from '@mubinflow/contracts'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { notFound } from '../../../platform/errors.ts'
import type { Implement } from '../../../platform/http.ts'
import { assertMenuChangeAllowed } from '../../catalog/index.ts'
import { addDishes } from '../application/add.ts'
import { plan, prefill, search } from '../application/dishes.ts'
import { applyPhotos, matchPhotos, preparePhoto } from '../application/photos.ts'
import { libraryImage } from '../application/pictures.ts'

export function libraryRoutes(implement: Implement): void {
  implement(api.preparePhoto, async (ctx, { body }) => ({ fileId: await preparePhoto(ctx, body.fileId) }))
  implement(api.matchPhotos, (ctx, { body }) => matchPhotos(ctx, body.brandId, body.names))
  implement(api.applyPhotos, async (ctx, { body }) => {
    await assertMenuChangeAllowed(ctx)
    return applyPhotos(ctx, body.photos)
  })
  implement(api.search, (ctx, { query }) => search(ctx, query))
  implement(api.plan, (ctx, { body }) => plan(ctx, body.brandId, body.keys))
  // Both change the menu, so whatever another module forbids about that, such as a franchise's locked menu, holds.
  implement(api.add, async (ctx, { body }) => {
    await assertMenuChangeAllowed(ctx)
    return addDishes(ctx, body)
  })
  implement(api.prefill, (ctx, { body }) => prefill(ctx, body.brandId, body.key))
}

const Key = z.object({ key: z.string().regex(/^[a-z0-9_-]{1,80}$/) })

/** The pictures of the library are the same for everybody and hold nothing private, so no sign-in is asked. */
export function libraryPictureRoutes(app: FastifyInstance): void {
  app.get('/library/pictures/:key', async (request, reply) => {
    const image = await libraryImage(Key.parse(request.params).key)
    if (!image) throw notFound('Picture')
    return reply
      .type(image.mime)
      .header('cache-control', 'public, max-age=86400')
      .header('x-content-type-options', 'nosniff')
      .send(image.data)
  })
}
