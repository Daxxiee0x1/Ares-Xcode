import crypto from 'node:crypto'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { createRateLimiter } from './middleware/rateLimit.js'
import { createApiRouter } from './routes/index.js'
import { createDataStore } from './store/dataStore.js'
import { AppError, sendError } from './utils/http.js'

export function createApp({ store = createDataStore(), rateLimitOptions } = {}) {
  const app = express()
  const isProd = process.env.NODE_ENV === 'production'

  app.disable('x-powered-by')

  app.use(
    helmet({
      // Vite HMR and preview iframes require relaxed CSP in dev.
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  )

  const allowedOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim())
    : true

  app.use(
    cors({
      origin: allowedOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'],
      preflightContinue: true,
      exposedHeaders: [
        'Location',
        'ETag',
        'Allow',
        'X-Total-Count',
        'X-Request-Id',
        'X-Response-Time',
        'X-RateLimit-Limit',
        'X-RateLimit-Remaining',
        'X-RateLimit-Reset',
      ],
    }),
  )

  app.use((req, res, next) => {
    const requestId = req.get('x-request-id') || crypto.randomUUID()
    const startedAt = process.hrtime.bigint()
    req.requestId = requestId
    res.setHeader('X-Request-Id', requestId)

    const originalEnd = res.end
    res.end = function wrappedEnd(...args) {
      if (!res.headersSent) {
        const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1e6
        res.setHeader('X-Response-Time', `${elapsedMs.toFixed(2)}ms`)
      }
      return originalEnd.apply(this, args)
    }
    return next()
  })

  app.use(express.json({ limit: '1mb' }))
  app.use(express.urlencoded({ extended: false, limit: '1mb' }))

  app.use('/api', createRateLimiter(rateLimitOptions))

  const apiRouter = createApiRouter(store)
  app.use('/api/v1', apiRouter)
  app.use('/api', apiRouter)

  app.use('/api', (req, res) => {
    if (req.method === 'OPTIONS') {
      return res.status(204).end()
    }
    return sendError(res, 404, 'ROUTE_NOT_FOUND', `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan.`)
  })

  app.use((err, _req, res, next) => {
    if (res.headersSent) return next(err)

    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return sendError(res, 400, 'INVALID_JSON', 'Body JSON tidak valid.')
    }

    if (err instanceof AppError) {
      return sendError(res, err.status, err.code, err.message, err.details)
    }

    const message = isProd ? 'Terjadi kesalahan internal pada server.' : err.message || 'Internal Server Error'
    return sendError(res, err.status || 500, 'INTERNAL_ERROR', message)
  })

  return { app, store }
}
