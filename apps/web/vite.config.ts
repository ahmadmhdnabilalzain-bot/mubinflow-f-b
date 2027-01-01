import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { loadEnv } from '../../scripts/load-env.ts'

loadEnv()

const port = Number(process.env.MF_WEB_PORT ?? 5173)
const api = `http://localhost:${process.env.MF_PORT ?? 4000}`

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  server: { port, strictPort: true, proxy: { '/api': { target: api, ws: true } } },
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
})
