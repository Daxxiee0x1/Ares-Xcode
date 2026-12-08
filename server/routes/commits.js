import crypto from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { validateBody } from '../middleware/validate.js'
import {
  applySort,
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
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Minimal satu field harus diisi untuk PATCH.',
  })

export function createCommitsRouter(store) {
  const router = Router()

  router
    .route('/')
    .options(setAllowHeader(['GET', 'HEAD', 'POST', 'OPTIONS']))
    .head((_req, res) => {
      res.setHeader('X-Total-Count', String(store.getState().commits.length))
      res.status(200).end()
    })
    .get((req, res) => {
      const { contributorId, q, sort } = req.query
      let items = store.getState().commits

      if (contributorId !== undefined) {
        const parsedId = Number.parseInt(String(contributorId), 10)
        if (!Number.isInteger(parsedId)) {
          return sendError(res, 400, 'INVALID_QUERY', 'Query contributorId harus angka.')
        }
        items = items.filter((c) => c.contributorId === parsedId)
      }

      if (q && typeof q === 'string') {
        const needle = q.trim().toLowerCase()
        items = items.filter(
          (c) =>
            c.hash.toLowerCase().includes(needle) ||
            c.pesan.toLowerCase().includes(needle) ||
            c.deskripsi.toLowerCase().includes(needle),
        )
      }

      items = applySort(items, sort || '-tanggal', ['tanggal', 'hash', 'contributorId', 'pesan'])
      const pagination = parsePagination(req.query)
      return sendCollection(res, req, items, pagination)
    })
    .post(validateBody(createCommitSchema), (req, res) => {
      const state = store.getState()
      const payload = req.validatedBody
      const contributorExists = state.contributors.some((k) => k.id === payload.contributorId)
      if (!contributorExists) {
        return sendError(
          res,
          404,
          'CONTRIBUTOR_NOT_FOUND',
          `Kontributor #${payload.contributorId} tidak ditemukan.`,
        )
      }

      const hash = (payload.hash || crypto.randomBytes(4).toString('hex').slice(0, 7)).toLowerCase()
      if (state.commits.some((c) => c.hash === hash)) {
        return sendError(res, 409, 'CONFLICT', `Commit dengan hash "${hash}" sudah ada.`)
      }

      const created = {
        hash,
        contributorId: payload.contributorId,
        tanggal: payload.tanggal || new Date().toISOString(),
        pesan: payload.pesan,
        deskripsi: payload.deskripsi,
      }

      state.commits.unshift(created)
      store.save()

      res.setHeader('Location', `${req.baseUrl}/${created.hash}`)
      return sendData(res, created, 201)
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'POST', 'OPTIONS']))

  router
    .route('/:hash')
    .options(setAllowHeader(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))
    .head((req, res) => {
      const exists = store.getState().commits.some((c) => c.hash === req.params.hash)
      return res.status(exists ? 200 : 404).end()
    })
    .get((req, res) => {
      const commit = store.getState().commits.find((c) => c.hash === req.params.hash)
      if (!commit) {
        return sendError(res, 404, 'NOT_FOUND', `Commit "${req.params.hash}" tidak ditemukan.`)
      }
      return sendData(res, pickFields(commit, req.query.fields))
    })
    .put(validateBody(replaceCommitSchema), (req, res) => {
      const state = store.getState()
      const idx = state.commits.findIndex((c) => c.hash === req.params.hash)
      if (idx === -1) {
        return sendError(res, 404, 'NOT_FOUND', `Commit "${req.params.hash}" tidak ditemukan.`)
      }

      if (!state.contributors.some((k) => k.id === req.validatedBody.contributorId)) {
        return sendError(
          res,
          404,
          'CONTRIBUTOR_NOT_FOUND',
          `Kontributor #${req.validatedBody.contributorId} tidak ditemukan.`,
        )
      }

      const updated = {
        hash: req.params.hash,
        ...req.validatedBody,
      }

      state.commits[idx] = updated
      store.save()
      return sendData(res, updated)
    })
    .patch(validateBody(patchCommitSchema), (req, res) => {
      const state = store.getState()
      const idx = state.commits.findIndex((c) => c.hash === req.params.hash)
      if (idx === -1) {
        return sendError(res, 404, 'NOT_FOUND', `Commit "${req.params.hash}" tidak ditemukan.`)
      }

      if (
        req.validatedBody.contributorId !== undefined &&
        !state.contributors.some((k) => k.id === req.validatedBody.contributorId)
      ) {
        return sendError(
          res,
          404,
          'CONTRIBUTOR_NOT_FOUND',
          `Kontributor #${req.validatedBody.contributorId} tidak ditemukan.`,
        )
      }

      const updated = { ...state.commits[idx], ...req.validatedBody }
      state.commits[idx] = updated
      store.save()
      return sendData(res, updated)
    })
    .delete((req, res) => {
      const state = store.getState()
      const idx = state.commits.findIndex((c) => c.hash === req.params.hash)
      if (idx === -1) {
        return sendError(res, 404, 'NOT_FOUND', `Commit "${req.params.hash}" tidak ditemukan.`)
      }

      state.commits.splice(idx, 1)
      store.save()
      return res.status(204).end()
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))

  return router
}
