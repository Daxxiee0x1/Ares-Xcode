import { Router } from 'express'
import { buildOpenApiSpec } from '../openapi.js'
import { methodNotAllowed, sendData, sendError, setAllowHeader } from '../utils/http.js'
import { createCommitsRouter } from './commits.js'
import { createContributorsRouter } from './contributors.js'
import { createFilesRouter } from './files.js'
import { createSettingsRouter } from './settings.js'
import { createTasksRouter } from './tasks.js'

export function createApiRouter(store) {
  const router = Router()

  router
    .route('/')
    .options(setAllowHeader(['GET', 'HEAD', 'OPTIONS']))
    .head((_req, res) => res.status(200).end())
    .get((req, res) => {
      const base = req.baseUrl || '/api/v1'
      return sendData(res, {
        name: 'Ares Xcode API',
        version: '1.0.0',
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'],
        endpoints: {
          health: `${base}/health`,
          openapi: `${base}/openapi.json`,
          files: `${base}/files`,
          tasks: `${base}/tasks`,
          contributors: `${base}/contributors`,
          commits: `${base}/commits`,
          settings: `${base}/settings`,
        },
      })
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'OPTIONS']))

  router
    .route('/health')
    .options(setAllowHeader(['GET', 'HEAD', 'OPTIONS']))
    .head((_req, res) => res.status(200).end())
    .get(async (_req, res) => {
      const base = { uptimeSeconds: Math.round(process.uptime()), timestamp: new Date().toISOString() }
      try {
        return sendData(res, { status: 'ok', ...base, counts: await store.stats() })
      } catch {
        return sendError(res, 503, 'DATABASE_UNAVAILABLE', 'Database tidak dapat dijangkau.')
      }
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'OPTIONS']))

  router
    .route('/openapi.json')
    .options(setAllowHeader(['GET', 'HEAD', 'OPTIONS']))
    .head((_req, res) => res.status(200).end())
    .get((req, res) => {
      return res.status(200).json(buildOpenApiSpec(req.baseUrl || '/api/v1'))
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'OPTIONS']))

  router.use('/files', createFilesRouter(store))
  router.use('/tasks', createTasksRouter(store))
  router.use('/contributors', createContributorsRouter(store))
  router.use('/commits', createCommitsRouter(store))
  router.use('/settings', createSettingsRouter(store))

  return router
}
