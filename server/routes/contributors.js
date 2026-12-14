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
  .refine((fields) => Object.keys(fields).length > 0, {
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

const notFound = (res, id) => sendError(res, 404, 'NOT_FOUND', `Kontributor #${id} tidak ditemukan.`)

export function createContributorsRouter(store) {
  const router = Router()

  router
    .route('/')
    .options(setAllowHeader(['GET', 'HEAD', 'POST', 'OPTIONS']))
    .head(async (_req, res) => {
      res.setHeader('X-Total-Count', String(await store.contributors.count()))
      res.status(200).end()
    })
    .get(async (req, res) => {
      const { peran, q, sort } = req.query
      const { perPage, offset, page } = parsePagination(req.query)
      const filters = {
        peran: typeof peran === 'string' ? peran : undefined,
        q: typeof q === 'string' ? q : undefined,
        sort,
      }
      const found = await store.contributors.list(filters, { limit: perPage, offset })
      return sendCollection(res, req, found, { page, perPage })
    })
    .post(validateBody(createContributorSchema), async (req, res) => {
      const { inisial, ...fields } = req.validatedBody
      const created = await store.contributors.create({
        ...fields,
        inisial: inisial || deriveInitials(fields.namaLengkap),
      })
      res.setHeader('Location', `${req.baseUrl}/${created.id}`)
      return sendData(res, created, 201)
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'POST', 'OPTIONS']))

  router
    .route('/:id')
    .all(parseNumericId)
    .options(setAllowHeader(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))
    .head(async (req, res) => {
      const contributor = await store.contributors.find(req.contributorId)
      return res.status(contributor ? 200 : 404).end()
    })
    .get(async (req, res) => {
      const contributor = await store.contributors.findWithCommitCount(req.contributorId)
      if (!contributor) return notFound(res, req.contributorId)
      return sendData(res, pickFields(contributor, req.query.fields))
    })
    .put(validateBody(replaceContributorSchema), async (req, res) => {
      const updated = await store.contributors.update(req.contributorId, req.validatedBody)
      if (!updated) return notFound(res, req.contributorId)
      return sendData(res, updated)
    })
    .patch(validateBody(patchContributorSchema), async (req, res) => {
      const updated = await store.contributors.update(req.contributorId, req.validatedBody)
      if (!updated) return notFound(res, req.contributorId)
      return sendData(res, updated)
    })
    .delete(async (req, res) => {
      const removed = await store.contributors.remove(req.contributorId)
      if (!removed) return notFound(res, req.contributorId)
      return res.status(204).end()
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))

  router
    .route('/:id/commits')
    .all(parseNumericId)
    .options(setAllowHeader(['GET', 'HEAD', 'POST', 'OPTIONS']))
    .head(async (req, res) => {
      const contributor = await store.contributors.findWithCommitCount(req.contributorId)
      if (!contributor) return res.status(404).end()
      res.setHeader('X-Total-Count', String(contributor.commitCount))
      return res.status(200).end()
    })
    .get(async (req, res) => {
      const contributor = await store.contributors.find(req.contributorId)
      if (!contributor) return notFound(res, req.contributorId)

      const { rows } = await store.commits.list(
        { contributorId: contributor.id, sort: req.query.sort },
        { limit: null, offset: 0 },
      )

      // Bentuk { kontributor, commit } dipertahankan karena RiwayatPage membacanya langsung.
      return sendData(res, {
        kontributor: { id: contributor.id, nama: contributor.namaLengkap, peran: contributor.peran },
        commit: rows,
      })
    })
    .post(validateBody(createCommitForContributorSchema), async (req, res) => {
      const contributor = await store.contributors.find(req.contributorId)
      if (!contributor) return notFound(res, req.contributorId)

      const created = await store.commits.create({ ...req.validatedBody, contributorId: contributor.id })
      res.setHeader('Location', `/api/v1/commits/${created.hash}`)
      return sendData(res, created, 201)
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'POST', 'OPTIONS']))

  return router
}
