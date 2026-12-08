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

const createContributorSchema = z.object({
  namaPanggilan: z.string().trim().min(1).max(40),
  namaLengkap: z.string().trim().min(1).max(100),
  peran: z.string().trim().min(1).max(60),
  inisial: z
    .string()
    .trim()
    .min(1)
    .max(4)
    .transform((v) => v.toUpperCase())
    .optional(),
})

const replaceContributorSchema = z.object({
  namaPanggilan: z.string().trim().min(1).max(40),
  namaLengkap: z.string().trim().min(1).max(100),
  peran: z.string().trim().min(1).max(60),
  inisial: z
    .string()
    .trim()
    .min(1)
    .max(4)
    .transform((v) => v.toUpperCase()),
})

const patchContributorSchema = z
  .object({
    namaPanggilan: z.string().trim().min(1).max(40).optional(),
    namaLengkap: z.string().trim().min(1).max(100).optional(),
    peran: z.string().trim().min(1).max(60).optional(),
    inisial: z
      .string()
      .trim()
      .min(1)
      .max(4)
      .transform((v) => v.toUpperCase())
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Minimal satu field harus diisi untuk PATCH.',
  })

const createCommitForContributorSchema = z.object({
  hash: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{7,40}$/i, 'Hash harus berupa 7-40 karakter heksadesimal.')
    .optional(),
  pesan: z.string().trim().min(1).max(160),
  deskripsi: z.string().trim().max(1000).default(''),
  tanggal: z.string().datetime({ offset: true }).optional(),
})

function deriveInitials(namaLengkap) {
  return namaLengkap
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('')
}

function parseNumericId(req, res, next) {
  const id = Number.parseInt(req.params.id, 10)
  if (!Number.isInteger(id) || id <= 0 || String(id) !== req.params.id) {
    return sendError(res, 400, 'INVALID_ID', 'ID kontributor harus berupa bilangan bulat positif.')
  }
  req.contributorId = id
  return next()
}

export function createContributorsRouter(store) {
  const router = Router()

  router
    .route('/')
    .options(setAllowHeader(['GET', 'HEAD', 'POST', 'OPTIONS']))
    .head((_req, res) => {
      res.setHeader('X-Total-Count', String(store.getState().contributors.length))
      res.status(200).end()
    })
    .get((req, res) => {
      const { peran, q, sort } = req.query
      let items = store.getState().contributors

      if (peran && typeof peran === 'string') {
        const allowed = peran.split(',').map((s) => s.trim().toLowerCase())
        items = items.filter((k) => allowed.includes(k.peran.toLowerCase()))
      }

      if (q && typeof q === 'string') {
        const needle = q.trim().toLowerCase()
        items = items.filter(
          (k) =>
            k.namaLengkap.toLowerCase().includes(needle) ||
            k.namaPanggilan.toLowerCase().includes(needle) ||
            k.peran.toLowerCase().includes(needle),
        )
      }

      items = applySort(items, sort, ['id', 'namaLengkap', 'namaPanggilan', 'peran'])
      const pagination = parsePagination(req.query)
      return sendCollection(res, req, items, pagination)
    })
    .post(validateBody(createContributorSchema), (req, res) => {
      const state = store.getState()
      const nextId = state.contributors.reduce((max, k) => Math.max(max, k.id), 0) + 1
      const payload = req.validatedBody
      const created = {
        id: nextId,
        namaPanggilan: payload.namaPanggilan,
        namaLengkap: payload.namaLengkap,
        peran: payload.peran,
        inisial: payload.inisial || deriveInitials(payload.namaLengkap),
      }

      state.contributors.push(created)
      store.save()

      res.setHeader('Location', `${req.baseUrl}/${created.id}`)
      return sendData(res, created, 201)
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'POST', 'OPTIONS']))

  router
    .route('/:id')
    .all(parseNumericId)
    .options(setAllowHeader(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))
    .head((req, res) => {
      const exists = store.getState().contributors.some((k) => k.id === req.contributorId)
      return res.status(exists ? 200 : 404).end()
    })
    .get((req, res) => {
      const state = store.getState()
      const contributor = state.contributors.find((k) => k.id === req.contributorId)
      if (!contributor) {
        return sendError(res, 404, 'NOT_FOUND', `Kontributor #${req.contributorId} tidak ditemukan.`)
      }
      const commitCount = state.commits.filter((c) => c.contributorId === contributor.id).length
      return sendData(res, pickFields({ ...contributor, commitCount }, req.query.fields))
    })
    .put(validateBody(replaceContributorSchema), (req, res) => {
      const state = store.getState()
      const idx = state.contributors.findIndex((k) => k.id === req.contributorId)
      if (idx === -1) {
        return sendError(res, 404, 'NOT_FOUND', `Kontributor #${req.contributorId} tidak ditemukan.`)
      }

      const updated = { id: req.contributorId, ...req.validatedBody }
      state.contributors[idx] = updated
      store.save()
      return sendData(res, updated)
    })
    .patch(validateBody(patchContributorSchema), (req, res) => {
      const state = store.getState()
      const idx = state.contributors.findIndex((k) => k.id === req.contributorId)
      if (idx === -1) {
        return sendError(res, 404, 'NOT_FOUND', `Kontributor #${req.contributorId} tidak ditemukan.`)
      }

      const updated = { ...state.contributors[idx], ...req.validatedBody }
      state.contributors[idx] = updated
      store.save()
      return sendData(res, updated)
    })
    .delete((req, res) => {
      const state = store.getState()
      const idx = state.contributors.findIndex((k) => k.id === req.contributorId)
      if (idx === -1) {
        return sendError(res, 404, 'NOT_FOUND', `Kontributor #${req.contributorId} tidak ditemukan.`)
      }

      state.contributors.splice(idx, 1)
      state.commits = state.commits.filter((c) => c.contributorId !== req.contributorId)
      store.save()
      return res.status(204).end()
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))

  router
    .route('/:id/commits')
    .all(parseNumericId)
    .options(setAllowHeader(['GET', 'HEAD', 'POST', 'OPTIONS']))
    .head((req, res) => {
      const state = store.getState()
      const contributor = state.contributors.find((k) => k.id === req.contributorId)
      if (!contributor) return res.status(404).end()
      const total = state.commits.filter((c) => c.contributorId === contributor.id).length
      res.setHeader('X-Total-Count', String(total))
      return res.status(200).end()
    })
    .get((req, res) => {
      const state = store.getState()
      const contributor = state.contributors.find((k) => k.id === req.contributorId)
      if (!contributor) {
        return sendError(res, 404, 'NOT_FOUND', `Kontributor #${req.contributorId} tidak ditemukan.`)
      }

      const commits = applySort(
        state.commits.filter((c) => c.contributorId === contributor.id),
        req.query.sort || '-tanggal',
        ['tanggal', 'hash', 'pesan'],
      )

      // Keeps the { kontributor, commit } structure expected by RiwayatPage alongside standard data envelope.
      return sendData(res, {
        kontributor: {
          id: contributor.id,
          nama: contributor.namaLengkap,
          peran: contributor.peran,
        },
        commit: commits,
      })
    })
    .post(validateBody(createCommitForContributorSchema), (req, res) => {
      const state = store.getState()
      const contributor = state.contributors.find((k) => k.id === req.contributorId)
      if (!contributor) {
        return sendError(res, 404, 'NOT_FOUND', `Kontributor #${req.contributorId} tidak ditemukan.`)
      }

      const hash = (req.validatedBody.hash || crypto.randomBytes(4).toString('hex').slice(0, 7)).toLowerCase()
      if (state.commits.some((c) => c.hash === hash)) {
        return sendError(res, 409, 'CONFLICT', `Commit dengan hash "${hash}" sudah ada.`)
      }

      const created = {
        hash,
        contributorId: contributor.id,
        tanggal: req.validatedBody.tanggal || new Date().toISOString(),
        pesan: req.validatedBody.pesan,
        deskripsi: req.validatedBody.deskripsi,
      }

      state.commits.unshift(created)
      store.save()

      res.setHeader('Location', `/api/v1/commits/${created.hash}`)
      return sendData(res, created, 201)
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'POST', 'OPTIONS']))

  return router
}
