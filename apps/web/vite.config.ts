import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { loadEnv } from '../../scripts/load-env.ts'

loadEnv()

const port = Number(process.env.MF_WEB_PORT ?? 5173)
const api = `http://localhost:${process.env.MF_PORT ?? 4000}`

/** While developing, answers the guests' addresses with their own small app, as the server does in production. */
const guestPages: Plugin = {
  name: 'guest-pages',
  configureServer(server) {
    server.middlewares.use((request, _response, next) => {
      if (/^\/(t|order|receipt|bill)\/|^\/kiosk(\?|$)/.test(request.url ?? '')) request.url = '/guest.html'
      next()
    })
  },
}

/**
 * Writes packed copies next to every script and style sheet. The server sends the smallest one a browser takes: Brotli
 * over https, gzip over the plain http of a venue's own network.
 */
const packed: Plugin = {
  name: 'packed',
  apply: 'build',
  // Read back from the disk: only then is every file as it will be served.
  writeBundle(options, bundle) {
    for (const fileName of Object.keys(bundle)) {
      if (!/\.(js|css)$/.test(fileName)) continue
      const file = path.join(options.dir ?? 'dist', fileName)
      const content = readFileSync(file)
      writeFileSync(`${file}.gz`, gzipSync(content, { level: 9 }))
      writeFileSync(
        `${file}.br`,
        brotliCompressSync(content, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }),
      )
    }
  },
}

export default defineConfig({
  plugins: [react(), tailwindcss(), guestPages, packed],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  server: { port, strictPort: true, proxy: { '/api': { target: api, ws: true } } },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 700,
    // Guests get their own entry: a phone on mobile data must not load the whole back office to read a menu.
    rollupOptions: {
      input: {
        main: new URL('./index.html', import.meta.url).pathname,
        guest: new URL('./guest.html', import.meta.url).pathname,
      },
    },
  },
})
