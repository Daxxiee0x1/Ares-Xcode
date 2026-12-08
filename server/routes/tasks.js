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

const createTaskSchema = z.object({
  teks: z.string().trim().min(1, 'Teks tugas wajib diisi.').max(200),
  selesai: z.boolean().default(false),
  prioritas: z.enum(['rendah', 'sedang', 'tinggi']).default('sedang'),
})

const replaceTaskSchema = z.object({
  teks: z.string().trim().min(1, 'Teks tugas wajib diisi.').max(200),
  selesai: z.boolean(),
  prioritas: z.enum(['rendah', 'sedang', 'tinggi']),
})

const patchTaskSchema = z
  .object({
    teks: z.string().trim().min(1, 'Teks tugas tidak boleh kosong.').max(200).optional(),
    selesai: z.boolean().optional(),
    prioritas: z.enum(['rendah', 'sedang', 'tinggi']).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Minimal satu field harus diisi untuk PATCH.',
  })

export function createTasksRouter(store) {
  const router = Router()

  router
    .route('/')
    .options(setAllowHeader(['GET', 'HEAD', 'POST', 'DELETE', 'OPTIONS']))
    .head((_req, res) => {
      res.setHeader('X-Total-Count', String(store.getState().tasks.length))
      res.status(200).end()
    })
    .get((req, res) => {
      const { status, prioritas, q, sort } = req.query
      let items = store.getState().tasks

      if (status === 'aktif') {
        items = items.filter((t) => !t.selesai)
      } else if (status === 'selesai') {
        items = items.filter((t) => t.selesai)
      }

      if (prioritas && typeof prioritas === 'string') {
        const allowed = prioritas.split(',').map((s) => s.trim().toLowerCase())
        items = items.filter((t) => allowed.includes(t.prioritas))
      }

      if (q && typeof q === 'string') {
        const needle = q.trim().toLowerCase()
        items = items.filter((t) => t.teks.toLowerCase().includes(needle))
      }

      items = applySort(items, sort, ['teks', 'selesai', 'prioritas', 'createdAt', 'updatedAt'])
      const pagination = parsePagination(req.query)
      return sendCollection(res, req, items, pagination)
    })
    .post(validateBody(createTaskSchema), (req, res) => {
      const state = store.getState()
      const now = new Date().toISOString()
      const created = {
        id: `tugas-${crypto.randomUUID().slice(0, 8)}`,
        teks: req.validatedBody.teks,
        selesai: req.validatedBody.selesai,
        prioritas: req.validatedBody.prioritas,
        createdAt: now,
        updatedAt: now,
      }

      state.tasks.push(created)
      store.save()

      res.setHeader('Location', `${req.baseUrl}/${created.id}`)
      return sendData(res, created, 201)
    })
    .delete((req, res) => {
      const state = store.getState()
      const status = req.query.status

      if (status !== 'selesai' && status !== 'all') {
        return sendError(
          res,
          400,
          'INVALID_BULK_DELETE',
          'Sertakan query ?status=selesai atau ?status=all untuk hapus massal.',
        )
      }

      const before = state.tasks.length
      state.tasks = status === 'selesai' ? state.tasks.filter((t) => !t.selesai) : []
      const deleted = before - state.tasks.length
      store.save()

      return sendData(res, { deleted, remaining: state.tasks.length })
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'POST', 'DELETE', 'OPTIONS']))

  router
    .route('/:id')
    .options(setAllowHeader(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))
    .head((req, res) => {
      const exists = store.getState().tasks.some((t) => t.id === req.params.id)
      return res.status(exists ? 200 : 404).end()
    })
    .get((req, res) => {
      const task = store.getState().tasks.find((t) => t.id === req.params.id)
      if (!task) {
        return sendError(res, 404, 'NOT_FOUND', `Tugas "${req.params.id}" tidak ditemukan.`)
      }
      return sendData(res, pickFields(task, req.query.fields))
    })
    .put(validateBody(replaceTaskSchema), (req, res) => {
      const state = store.getState()
      const idx = state.tasks.findIndex((t) => t.id === req.params.id)
      if (idx === -1) {
        return sendError(res, 404, 'NOT_FOUND', `Tugas "${req.params.id}" tidak ditemukan.`)
      }

      const existing = state.tasks[idx]
      const updated = {
        id: existing.id,
        teks: req.validatedBody.teks,
        selesai: req.validatedBody.selesai,
        prioritas: req.validatedBody.prioritas,
        createdAt: existing.createdAt,
        updatedAt: new Date().toISOString(),
      }

      state.tasks[idx] = updated
      store.save()
      return sendData(res, updated)
    })
    .patch(validateBody(patchTaskSchema), (req, res) => {
      const state = store.getState()
      const idx = state.tasks.findIndex((t) => t.id === req.params.id)
      if (idx === -1) {
        return sendError(res, 404, 'NOT_FOUND', `Tugas "${req.params.id}" tidak ditemukan.`)
      }

      const updated = {
        ...state.tasks[idx],
        ...req.validatedBody,
        updatedAt: new Date().toISOString(),
      }

      state.tasks[idx] = updated
      store.save()
      return sendData(res, updated)
    })
    .delete((req, res) => {
      const state = store.getState()
      const idx = state.tasks.findIndex((t) => t.id === req.params.id)
      if (idx === -1) {
        return sendError(res, 404, 'NOT_FOUND', `Tugas "${req.params.id}" tidak ditemukan.`)
      }

      state.tasks.splice(idx, 1)
      store.save()
      return res.status(204).end()
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))

  return router
}
