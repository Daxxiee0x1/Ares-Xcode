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

const PRIORITAS = z.enum(['rendah', 'sedang', 'tinggi'])
const teks = (message) => z.string().trim().min(1, message).max(200)

const createTaskSchema = z.object({
  teks: teks('Teks tugas wajib diisi.'),
  selesai: z.boolean().default(false),
  prioritas: PRIORITAS.default('sedang'),
})

const replaceTaskSchema = z.object({
  teks: teks('Teks tugas wajib diisi.'),
  selesai: z.boolean(),
  prioritas: PRIORITAS,
})

const patchTaskSchema = z
  .object({
    teks: teks('Teks tugas tidak boleh kosong.').optional(),
    selesai: z.boolean().optional(),
    prioritas: PRIORITAS.optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, {
    message: 'Minimal satu field harus diisi untuk PATCH.',
  })

const notFound = (res, id) => sendError(res, 404, 'NOT_FOUND', `Tugas "${id}" tidak ditemukan.`)

export function createTasksRouter(store) {
  const router = Router()

  router
    .route('/')
    .options(setAllowHeader(['GET', 'HEAD', 'POST', 'DELETE', 'OPTIONS']))
    .head(async (_req, res) => {
      res.setHeader('X-Total-Count', String(await store.tasks.count()))
      res.status(200).end()
    })
    .get(async (req, res) => {
      const { status, prioritas, q, sort } = req.query
      const { perPage, offset, page } = parsePagination(req.query)
      const filters = {
        status,
        prioritas: typeof prioritas === 'string' ? prioritas : undefined,
        q: typeof q === 'string' ? q : undefined,
        sort,
      }
      const found = await store.tasks.list(filters, { limit: perPage, offset })
      return sendCollection(res, req, found, { page, perPage })
    })
    .post(validateBody(createTaskSchema), async (req, res) => {
      const created = await store.tasks.create(req.validatedBody)
      res.setHeader('Location', `${req.baseUrl}/${created.id}`)
      return sendData(res, created, 201)
    })
    .delete(async (req, res) => {
      const { status } = req.query
      if (status !== 'selesai' && status !== 'all') {
        return sendError(
          res,
          400,
          'INVALID_BULK_DELETE',
          'Sertakan query ?status=selesai atau ?status=all untuk hapus massal.',
        )
      }
      return sendData(res, await store.tasks.removeCompletedOrAll(status))
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'POST', 'DELETE', 'OPTIONS']))

  router
    .route('/:id')
    .options(setAllowHeader(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))
    .head(async (req, res) => {
      const task = await store.tasks.find(req.params.id)
      return res.status(task ? 200 : 404).end()
    })
    .get(async (req, res) => {
      const task = await store.tasks.find(req.params.id)
      if (!task) return notFound(res, req.params.id)
      return sendData(res, pickFields(task, req.query.fields))
    })
    .put(validateBody(replaceTaskSchema), async (req, res) => {
      const updated = await store.tasks.update(req.params.id, req.validatedBody)
      if (!updated) return notFound(res, req.params.id)
      return sendData(res, updated)
    })
    .patch(validateBody(patchTaskSchema), async (req, res) => {
      const updated = await store.tasks.update(req.params.id, req.validatedBody)
      if (!updated) return notFound(res, req.params.id)
      return sendData(res, updated)
    })
    .delete(async (req, res) => {
      const removed = await store.tasks.remove(req.params.id)
      if (!removed) return notFound(res, req.params.id)
      return res.status(204).end()
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))

  return router
}
