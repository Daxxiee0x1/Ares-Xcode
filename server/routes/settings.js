import { Router } from 'express'
import { z } from 'zod'
import { validateBody } from '../middleware/validate.js'
import { methodNotAllowed, sendData, setAllowHeader } from '../utils/http.js'

const replaceSettingsSchema = z.object({
  ukuranEditor: z.number().int().min(12).max(24),
  langkahUkuran: z.union([z.literal(1), z.literal(2)]),
  riwayatUkuran: z.array(z.number().int().min(12).max(24)).min(1).max(50),
  tema: z.enum(['system', 'light', 'dark']),
})

const patchSettingsSchema = z
  .object({
    ukuranEditor: z.number().int().min(12).max(24).optional(),
    langkahUkuran: z.union([z.literal(1), z.literal(2)]).optional(),
    riwayatUkuran: z.array(z.number().int().min(12).max(24)).min(1).max(50).optional(),
    tema: z.enum(['system', 'light', 'dark']).optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, {
    message: 'Minimal satu field harus diisi untuk PATCH.',
  })

export function createSettingsRouter(store) {
  const router = Router()

  router
    .route('/')
    .options(setAllowHeader(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))
    .head((_req, res) => {
      res.status(200).end()
    })
    .get(async (_req, res) => sendData(res, await store.settings.get()))
    .put(validateBody(replaceSettingsSchema), async (req, res) => {
      return sendData(res, await store.settings.replace(req.validatedBody))
    })
    .patch(validateBody(patchSettingsSchema), async (req, res) => {
      return sendData(res, await store.settings.patch(req.validatedBody))
    })
    .delete(async (_req, res) => sendData(res, await store.settings.reset()))
    .all(methodNotAllowed(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))

  return router
}
