import { Router } from 'express'
import { z } from 'zod'
import { validateBody } from '../middleware/validate.js'
import { DEFAULT_SETTINGS } from '../store/dataStore.js'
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
  .refine((data) => Object.keys(data).length > 0, {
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
    .get((_req, res) => {
      return sendData(res, store.getState().settings)
    })
    .put(validateBody(replaceSettingsSchema), (req, res) => {
      const state = store.getState()
      state.settings = { ...req.validatedBody }
      store.save()
      return sendData(res, state.settings)
    })
    .patch(validateBody(patchSettingsSchema), (req, res) => {
      const state = store.getState()
      const current = state.settings
      const next = { ...current, ...req.validatedBody }

      if (
        req.validatedBody.ukuranEditor !== undefined &&
        req.validatedBody.riwayatUkuran === undefined &&
        req.validatedBody.ukuranEditor !== current.ukuranEditor
      ) {
        next.riwayatUkuran = [...current.riwayatUkuran.slice(-49), req.validatedBody.ukuranEditor]
      }

      state.settings = next
      store.save()
      return sendData(res, state.settings)
    })
    .delete((_req, res) => {
      const state = store.getState()
      state.settings = { ...DEFAULT_SETTINGS, riwayatUkuran: [...DEFAULT_SETTINGS.riwayatUkuran] }
      store.save()
      return sendData(res, state.settings)
    })
    .all(methodNotAllowed(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']))

  return router
}
