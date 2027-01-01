import { loadEnv } from '../../../scripts/load-env.ts'
import { buildApp } from './app.ts'
import { loadConfig } from './platform/config.ts'

loadEnv()

const config = loadConfig()
const app = await buildApp(config)
await app.startBackground()
await app.http.listen({ port: config.port, host: config.host })

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.close().then(
      () => process.exit(0),
      () => process.exit(1),
    )
  })
}
