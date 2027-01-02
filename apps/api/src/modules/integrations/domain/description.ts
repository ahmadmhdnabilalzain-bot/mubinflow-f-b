import { publicV1 } from '@mubinflow/contracts'
import { z } from 'zod'

const schema = (s: z.ZodType) => z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' })

/** The OpenAPI description of version 1, made from its contract. */
export function apiDescription(serverUrl: string) {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const route of Object.values(publicV1)) {
    const url = `/api${route.path.replace(/:(\w+)/g, '{$1}')}`
    const body = 'body' in route ? route.body : undefined
    const query = 'query' in route ? (schema(route.query).properties ?? {}) : {}
    paths[url] = {
      ...paths[url],
      [route.method.toLowerCase()]: {
        summary: route.summary,
        ...(route.scope ? { 'x-scope': route.scope } : {}),
        security: [{ key: [] }],
        parameters: [
          ...(route.path.includes(':id')
            ? [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }]
            : []),
          ...Object.entries(query).map(([name, value]) => ({
            name,
            in: 'query',
            required: true,
            schema: value,
          })),
        ],
        ...(body ? { requestBody: { content: { 'application/json': { schema: schema(body) } } } } : {}),
        responses: {
          200: { description: 'OK', content: { 'application/json': { schema: schema(route.response) } } },
        },
      },
    }
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'MubinFlow F&B public API',
      version: '1',
      description:
        'Send the key as "Authorization: Bearer mfk_...". Money is whole fils. Quantities are thousandths. A key ' +
        'reaches one branch and only what it was given. At most 120 requests a minute for a key.',
    },
    servers: [{ url: serverUrl }],
    components: { securitySchemes: { key: { type: 'http', scheme: 'bearer' } } },
    paths,
  }
}
