import { Router } from 'express'
import { z } from 'zod'
import { validateBody } from '../middleware/validate.js'
import {
  methodNotAllowed,
  parsePagination,
  pickFields,
  sendCollection,
  sendData,
  sendError,
  setAllowHeader,
} from '../utils/http.js'

const createCommitSchema = z.object({
  contributorId: z.number().int().positive(),
  hash: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{7,40}$/i, 'Hash harus berupa 7-40 karakter heksadesimal.')
    .optional(),
  pesan: z.string().trim().min(1).max(160),
  deskripsi: z.string().trim().max(1000).default(''),
  tanggal: z.string().datetime({ offset: true }).optional(),
})

const replaceCommitSchema = z.object({
  contributorId: z.number().int().positive(),
  pesan: z.string().trim().min(1).max(160),
  deskripsi: z.string().trim().max(1000),
  tanggal: z.string().datetime({ offset: true }),
})

const patchCommitSchema = z
  .object({
    contributorId: z.number().int().positive().optional(),
    pesan: z.string().trim().min(1).max(160).optional(),
    deskripsi: z.string().trim().max(1000).optional(),
    tanggal: z.string().datetime({ offset: true }).optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, {
    message: 'Minimal satu field harus diisi untuk PATCH.',
  })

const notFound = (res, hash) => sendError(res, 404, 'NOT_FOUND', `Commit "${hash}" tidak ditemukan.`)

export function createCommitsRouter(store) {
  const router = Router()

  router
    .route('/')
    .options(setAllowHeader(['GET', 'HEAD', 'POST', 'OPTIONS']))
    .head(async (_req, res) => {
      res.setHeader('X-Total-Count', String(await store.commits.count()))
      res.status(200).end()
    })
    .get(async (req, res) => {
      const { contributorId, q, sort } = req.query
      const { perPage, offset, page } = parsePagination(req.query)

      let contributorFilter
      if (contributorId !== undefined) {
        contributorFilter = Number.parseInt(String(contributorId), 10)
        if (!Number.isInteger(contributorFilter)) {
          return sendError(res, 400, 'INVALID_QUERY', 'Query contributorId harus angka.')
        }
      }

      const found = await store.commits.list(
        { contributorId: contributorFilter, q: typeof q === 'string' ? q : undefined, sort },
        { limit: perPage, offset },
      )
      return sendCollection(res, req, found, { page, perPage })
    })
    .post(validateBody(createCommitSchema), async (req, res) => {
      const created = await store.commits.create(req.validatedBody)
      res.setHeader('Location', `${req.baseUrl}/${created.hash}`)
      return sendData(res, created, 201)
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'POST', 'OPTIONS']))

  router
    .route('/:hash')
    .options(setAllowHeader(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))
    .head(async (req, res) => {
      const commit = await store.commits.find(req.params.hash)
      return res.status(commit ? 200 : 404).end()
    })
    .get(async (req, res) => {
      const commit = await store.commits.find(req.params.hash)
      if (!commit) return notFound(res, req.params.hash)
      return sendData(res, pickFields(commit, req.query.fields))
    })
    .put(validateBody(replaceCommitSchema), async (req, res) => {
      const updated = await store.commits.update(req.params.hash, req.validatedBody)
      if (!updated) return notFound(res, req.params.hash)
      return sendData(res, updated)
    })
    .patch(validateBody(patchCommitSchema), async (req, res) => {
      const updated = await store.commits.update(req.params.hash, req.validatedBody)
      if (!updated) return notFound(res, req.params.hash)
      return sendData(res, updated)
    })
    .delete(async (req, res) => {
      const removed = await store.commits.remove(req.params.hash)
      if (!removed) return notFound(res, req.params.hash)
      return res.status(204).end()
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))

  return router
}
