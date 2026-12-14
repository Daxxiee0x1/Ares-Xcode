import { sendError } from '../utils/http.js'

export function validateBody(schema) {
  return function validateBodyMiddleware(req, res, next) {
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        field: issue.path.join('.') || 'body',
        code: String(issue.code || 'INVALID_VALUE').toUpperCase(),
        message: issue.message,
      }))
      return sendError(res, 422, 'VALIDATION_ERROR', 'Validasi payload gagal.', details)
    }
    req.validatedBody = parsed.data
    return next()
  }
}
