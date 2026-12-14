import crypto from 'node:crypto'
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

const SAFE_FILENAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/

const createFileSchema = z.object({
  nama: z
    .string()
    .trim()
    .regex(SAFE_FILENAME_RE, 'Nama berkas hanya boleh huruf, angka, titik, garis bawah, atau tanda hubung.'),
  bahasa: z.enum(['html', 'css', 'js', 'json', 'md']).default('html'),
  ringkasan: z.string().trim().max(240).default(''),
  kode: z.string().max(200_000).default(''),
})

const replaceFileSchema = z.object({
  bahasa: z.enum(['html', 'css', 'js', 'json', 'md']),
  ringkasan: z.string().trim().max(240),
  kode: z.string().max(200_000),
})

const patchFileSchema = z
  .object({
    bahasa: z.enum(['html', 'css', 'js', 'json', 'md']).optional(),
    ringkasan: z.string().trim().max(240).optional(),
    kode: z.string().max(200_000).optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, {
    message: 'Minimal satu field harus diisi untuk PATCH.',
  })

function computeEtag(file) {
  const digest = crypto
    .createHash('sha256')
    .update(`${file.nama}:${file.bahasa}:${file.kode}:${file.updatedAt}`)
    .digest('hex')
    .slice(0, 16)
  return `"${digest}"`
}

function validateFileNameParam(req, res, next) {
  const { name } = req.params
  if (!SAFE_FILENAME_RE.test(name) || name.includes('..')) {
    return sendError(res, 400, 'INVALID_FILENAME', 'Nama berkas tidak valid.')
  }
  return next()
}

const notFound = (res, nama) => sendError(res, 404, 'NOT_FOUND', `Berkas "${nama}" tidak ditemukan.`)

export function createFilesRouter(store) {
  const router = Router()

  router
    .route('/')
    .options(setAllowHeader(['GET', 'HEAD', 'POST', 'OPTIONS']))
    .head(async (_req, res) => {
      res.setHeader('X-Total-Count', String(await store.files.count()))
      res.status(200).end()
    })
    .get(async (req, res) => {
      const { bahasa, q, sort } = req.query
      const { perPage, offset, page } = parsePagination(req.query)
      const filters = {
        bahasa: typeof bahasa === 'string' ? bahasa : undefined,
        q: typeof q === 'string' ? q : undefined,
        sort,
      }
      const found = await store.files.list(filters, { limit: perPage, offset })
      return sendCollection(res, req, found, { page, perPage })
    })
    .post(validateBody(createFileSchema), async (req, res) => {
      const created = await store.files.create(req.validatedBody)
      if (!created) {
        return sendError(res, 409, 'CONFLICT', `Berkas "${req.validatedBody.nama}" sudah ada.`)
      }
      res.setHeader('Location', `${req.baseUrl}/${encodeURIComponent(created.nama)}`)
      res.setHeader('ETag', computeEtag(created))
      return sendData(res, created, 201)
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'POST', 'OPTIONS']))

  router
    .route('/:name')
    .all(validateFileNameParam)
    .options(setAllowHeader(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))
    .head(async (req, res) => {
      const file = await store.files.find(req.params.name)
      if (!file) return res.status(404).end()
      res.setHeader('ETag', computeEtag(file))
      res.setHeader('X-File-Language', file.bahasa)
      return res.status(200).end()
    })
    .get(async (req, res) => {
      const file = await store.files.find(req.params.name)
      if (!file) return notFound(res, req.params.name)
      res.setHeader('ETag', computeEtag(file))
      return sendData(res, pickFields(file, req.query.fields))
    })
    .put(validateBody(replaceFileSchema), async (req, res) => {
      const updated = await store.files.update(req.params.name, req.validatedBody)
      if (!updated) return notFound(res, req.params.name)
      res.setHeader('ETag', computeEtag(updated))
      return sendData(res, updated)
    })
    .patch(validateBody(patchFileSchema), async (req, res) => {
      const updated = await store.files.update(req.params.name, req.validatedBody)
      if (!updated) return notFound(res, req.params.name)
      res.setHeader('ETag', computeEtag(updated))
      return sendData(res, updated)
    })
    .delete(async (req, res) => {
      const removed = await store.files.remove(req.params.name)
      if (!removed) return notFound(res, req.params.name)
      return res.status(204).end()
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))

  router
    .route('/:name/reset')
    .all(validateFileNameParam)
    .options(setAllowHeader(['POST', 'OPTIONS']))
    .post(async (req, res) => {
      const bawaan = store.getDefaultFile(req.params.name)
      if (!bawaan) {
        return sendError(res, 404, 'NOT_FOUND', `Berkas bawaan "${req.params.name}" tidak ditemukan.`)
      }
      return sendData(res, await store.files.restoreDefault(bawaan))
    })
    .all(methodNotAllowed(['POST', 'OPTIONS']))

  return router
}
