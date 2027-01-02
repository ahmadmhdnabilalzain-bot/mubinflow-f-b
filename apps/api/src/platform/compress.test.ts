import { gunzipSync } from 'node:zlib'
import Fastify from 'fastify'
import { expect, it } from 'vitest'
import { compressJson } from './compress.ts'

const long = { items: Array.from({ length: 200 }, (_, i) => ({ n: i, name: 'مارغريتا Margherita' })) }

async function ask(headers: Record<string, string>, what = long) {
  const app = Fastify()
  compressJson(app)
  app.get('/', async () => what)
  const response = await app.inject({ url: '/', headers })
  await app.close()
  return response
}

it('packs a long answer for whoever takes it packed, and it unpacks to the same', async () => {
  const response = await ask({ 'accept-encoding': 'br, gzip' })
  expect(response.headers['content-encoding']).toBe('gzip')
  expect(response.headers.vary).toBe('accept-encoding')
  expect(Number(response.headers['content-length'])).toBe(response.rawPayload.length)
  expect(JSON.parse(gunzipSync(response.rawPayload).toString())).toEqual(long)
})

it.each([
  ['somebody who does not ask', {}],
  ['somebody who refuses it', { 'accept-encoding': 'gzip;q=0, br' }],
  ['a request the cloud passed to a venue server', { 'accept-encoding': 'gzip', 'x-mf-relay-key': 'k' }],
] as [string, Record<string, string>][])('leaves the answer as it is for %s', async (_, headers) => {
  const response = await ask(headers)
  expect(response.headers['content-encoding']).toBeUndefined()
  expect(response.json()).toEqual(long)
})

it('leaves a short answer alone', async () => {
  const response = await ask({ 'accept-encoding': 'gzip' }, { items: [] })
  expect(response.headers['content-encoding']).toBeUndefined()
})
