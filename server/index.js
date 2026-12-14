import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import './env.js'
import { createApp } from './app.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const DIST_DIR = path.join(PROJECT_ROOT, 'dist')

const PORT = Number.parseInt(process.env.PORT || '3001', 10)
const HOST = process.env.HOST || '0.0.0.0'
const IS_PROD = process.env.NODE_ENV === 'production'
const API_ONLY = process.env.API_ONLY === 'true' || process.argv.includes('--api-only')

async function startServer() {
  const { app, store } = createApp()
  await store.ping()
  let viteServer = null

  if (!API_ONLY) {
    if (IS_PROD) {
      if (fs.existsSync(DIST_DIR)) {
        app.use(express.static(DIST_DIR))
        app.get('/{*splat}', (_req, res) => {
          res.sendFile(path.join(DIST_DIR, 'index.html'))
        })
      }
    } else {
      const { createServer: createViteServer } = await import('vite')
      viteServer = await createViteServer({
        root: PROJECT_ROOT,
        server: { middlewareMode: true },
        appType: 'spa',
      })
      app.use(viteServer.middlewares)
    }
  }

  const server = app.listen(PORT, HOST, () => {
    const mode = API_ONLY ? 'api-only' : IS_PROD ? 'production' : 'express+vite'
    console.log(`Ares Xcode server (${mode}) berjalan di http://${HOST}:${PORT}`)
    console.log(`API base URL: http://localhost:${PORT}/api/v1`)
  })

  const shutdown = async () => {
    server.close(async () => {
      if (viteServer) await viteServer.close()
      await store.close()
      process.exit(0)
    })
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

startServer().catch((err) => {
  console.error('Gagal menjalankan server Ares Xcode:', err)
  process.exit(1)
})
