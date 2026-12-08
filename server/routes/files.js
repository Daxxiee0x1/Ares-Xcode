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
  .refine((data) => Object.keys(data).length > 0, {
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

export function createFilesRouter(store) {
  const router = Router()

  router
    .route('/')
    .options(setAllowHeader(['GET', 'HEAD', 'POST', 'OPTIONS']))
    .head((_req, res) => {
      res.setHeader('X-Total-Count', String(store.getState().files.length))
      res.status(200).end()
    })
    .get((req, res) => {
      const { bahasa, q, sort } = req.query
      let items = store.getState().files

      if (bahasa && typeof bahasa === 'string') {
        const allowed = bahasa.split(',').map((s) => s.trim().toLowerCase())
        items = items.filter((f) => allowed.includes(f.bahasa.toLowerCase()))
      }

      if (q && typeof q === 'string') {
        const needle = q.trim().toLowerCase()
        items = items.filter(
          (f) =>
            f.nama.toLowerCase().includes(needle) ||
            f.ringkasan.toLowerCase().includes(needle) ||
            f.kode.toLowerCase().includes(needle),
        )
      }

      items = applySort(items, sort, ['nama', 'bahasa', 'updatedAt'])
      const pagination = parsePagination(req.query)
      return sendCollection(res, req, items, pagination)
    })
    .post(validateBody(createFileSchema), (req, res) => {
      const state = store.getState()
      const payload = req.validatedBody
      const exists = state.files.some(
        (f) => f.nama.toLowerCase() === payload.nama.toLowerCase(),
      )
      if (exists) {
        return sendError(res, 409, 'CONFLICT', `Berkas "${payload.nama}" sudah ada.`)
      }

      const created = {
        nama: payload.nama,
        bahasa: payload.bahasa,
        ringkasan: payload.ringkasan,
        kode: payload.kode,
        bawaan: false,
        updatedAt: new Date().toISOString(),
      }

      state.files.push(created)
      store.save()

      res.setHeader('Location', `${req.baseUrl}/${encodeURIComponent(created.nama)}`)
      res.setHeader('ETag', computeEtag(created))
      return sendData(res, created, 201)
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'POST', 'OPTIONS']))

  router
    .route('/:name')
    .all(validateFileNameParam)
    .options(setAllowHeader(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))
    .head((req, res) => {
      const file = store.getState().files.find((f) => f.nama === req.params.name)
      if (!file) return res.status(404).end()
      res.setHeader('ETag', computeEtag(file))
      res.setHeader('X-File-Language', file.bahasa)
      return res.status(200).end()
    })
    .get((req, res) => {
      const file = store.getState().files.find((f) => f.nama === req.params.name)
      if (!file) {
        return sendError(res, 404, 'NOT_FOUND', `Berkas "${req.params.name}" tidak ditemukan.`)
      }
      res.setHeader('ETag', computeEtag(file))
      return sendData(res, pickFields(file, req.query.fields))
    })
    .put(validateBody(replaceFileSchema), (req, res) => {
      const state = store.getState()
      const idx = state.files.findIndex((f) => f.nama === req.params.name)
      if (idx === -1) {
        return sendError(res, 404, 'NOT_FOUND', `Berkas "${req.params.name}" tidak ditemukan.`)
      }

      const existing = state.files[idx]
      const updated = {
        nama: existing.nama,
        bahasa: req.validatedBody.bahasa,
        ringkasan: req.validatedBody.ringkasan,
        kode: req.validatedBody.kode,
        bawaan: existing.bawaan,
        updatedAt: new Date().toISOString(),
      }

      state.files[idx] = updated
      store.save()

      res.setHeader('ETag', computeEtag(updated))
      return sendData(res, updated)
    })
    .patch(validateBody(patchFileSchema), (req, res) => {
      const state = store.getState()
      const idx = state.files.findIndex((f) => f.nama === req.params.name)
      if (idx === -1) {
        return sendError(res, 404, 'NOT_FOUND', `Berkas "${req.params.name}" tidak ditemukan.`)
      }

      const updated = {
        ...state.files[idx],
        ...req.validatedBody,
        updatedAt: new Date().toISOString(),
      }

      state.files[idx] = updated
      store.save()

      res.setHeader('ETag', computeEtag(updated))
      return sendData(res, updated)
    })
    .delete((req, res) => {
      const state = store.getState()
      const idx = state.files.findIndex((f) => f.nama === req.params.name)
      if (idx === -1) {
        return sendError(res, 404, 'NOT_FOUND', `Berkas "${req.params.name}" tidak ditemukan.`)
      }

      state.files.splice(idx, 1)
      store.save()
      return res.status(204).end()
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))

  router
    .route('/:name/reset')
    .all(validateFileNameParam)
    .options(setAllowHeader(['POST', 'OPTIONS']))
    .post((req, res) => {
      const bawaan = store.getDefaultFile(req.params.name)
      if (!bawaan) {
        return sendError(
          res,
          404,
          'NOT_FOUND',
          `Berkas bawaan "${req.params.name}" tidak ditemukan.`,
        )
      }

      const state = store.getState()
      const idx = state.files.findIndex((f) => f.nama === req.params.name)
      const restored = {
        nama: bawaan.nama,
        bahasa: bawaan.bahasa,
        ringkasan: bawaan.ringkasan,
        kode: bawaan.kode,
        bawaan: true,
        updatedAt: new Date().toISOString(),
      }

      if (idx === -1) {
        state.files.push(restored)
      } else {
        state.files[idx] = restored
      }
      store.save()

      return sendData(res, restored)
    })
    .all(methodNotAllowed(['POST', 'OPTIONS']))

  return router
}
